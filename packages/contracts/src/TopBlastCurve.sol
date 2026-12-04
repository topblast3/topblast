// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Initializable } from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {
    ReentrancyGuardTransient
} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { Address } from "@openzeppelin/contracts/utils/Address.sol";

import { ITopBlastFeeVault } from "./interfaces/ITopBlastFeeVault.sol";
import { ITopBlastGraduationAdapter } from "./interfaces/ITopBlastGraduationAdapter.sol";
import { ITopBlastLaunchFactory } from "./interfaces/ITopBlastLaunchFactory.sol";
import { TopBlastConstants } from "./libraries/TopBlastConstants.sol";
import { TopBlastCurveMath } from "./libraries/TopBlastCurveMath.sol";
import { FeeDestination, LaunchConfig, ProtectionConfig } from "./libraries/TopBlastTypes.sol";

/// @notice Native-currency constant-product curve used before v4 graduation.
contract TopBlastCurve is Initializable, ReentrancyGuardTransient {
    using Address for address payable;
    using SafeERC20 for IERC20;

    error BuyLimitExceeded();
    error CurveClosed();
    error Expired();
    error InvalidAmount();
    error InvalidConfiguration();
    error MaxWalletExceeded();
    error SlippageExceeded();
    error GraduationInProgress();
    error GraduationUnavailable();
    error InvalidGraduationResult();
    error ThresholdNotReached();
    error Unauthorized();

    event CurveTrade(
        address indexed token,
        address indexed recipient,
        bool indexed isBuy,
        uint256 nativeAmount,
        uint256 tokenAmount,
        uint256 nativeRaised
    );
    event FeeRecipientUpdated(address indexed previousRecipient, address indexed newRecipient);
    event GraduationThresholdReached(address indexed token, uint256 nativeRaised);
    event GraduationAttempted(address indexed token, address indexed adapter);
    event Graduated(
        address indexed token, address indexed pool, uint256 nativeAmount, uint256 tokenAmount
    );
    event ProtectedPurchaseRecorded(
        address indexed token, address indexed recipient, uint256 amount, uint256 cumulative
    );
    event TokenInitialized(address indexed token);

    address public factory;
    address public token;
    address public creator;
    address public quote;
    address public feeRecipient;
    ITopBlastFeeVault public feeVault;
    uint16 public creatorFeeBps;
    uint64 public launchedAt;
    uint64 public launchedAtBlock;

    LaunchConfig public config;
    FeeDestination public feeDestination;
    ProtectionConfig public protection;
    uint256 public nativeRaised;
    uint256 public protectionTaxAccrued;
    bool public thresholdReached;
    uint8 public graduationState;
    address public graduationPool;
    mapping(address recipient => uint256 amount) public purchasedDuringProtection;

    constructor() {
        _disableInitializers();
    }

    function initialize(
        address factory_,
        address creator_,
        address quote_,
        address feeRecipient_,
        address feeVault_,
        uint16 creatorFeeBps_,
        LaunchConfig calldata config_,
        FeeDestination calldata feeDestination_,
        ProtectionConfig calldata protection_
    ) external initializer {
        _validateInitialization(
            factory_, creator_, feeRecipient_, feeVault_, creatorFeeBps_, config_, protection_
        );

        factory = factory_;
        creator = creator_;
        quote = quote_;
        feeRecipient = feeRecipient_;
        feeVault = ITopBlastFeeVault(feeVault_);
        creatorFeeBps = creatorFeeBps_;
        config = config_;
        feeDestination = feeDestination_;
        protection = protection_;
        launchedAt = uint64(block.timestamp);
        launchedAtBlock = uint64(block.number);
    }

    function initializeToken(address token_) external {
        if (msg.sender != factory || token != address(0) || token_ == address(0)) {
            revert Unauthorized();
        }

        token = token_;
        emit TokenInitialized(token_);
    }

    function setFeeRecipient(address newRecipient) external {
        if (msg.sender != creator || newRecipient == address(0)) revert Unauthorized();

        address previousRecipient = feeRecipient;
        feeRecipient = newRecipient;
        emit FeeRecipientUpdated(previousRecipient, newRecipient);
    }

    function quoteBuy(uint256 grossNative)
        public
        view
        returns (
            uint256 tokensOut,
            uint256 protocolFee,
            uint256 creatorFee,
            uint256 protectionTax,
            uint256 acceptedGross
        )
    {
        acceptedGross = grossNative;
        uint256 netNative;
        (protocolFee, creatorFee, protectionTax, netNative) =
            _feeBreakdown(acceptedGross, protectionTaxBps());

        uint256 remaining = config.graduationThresholdNative - nativeRaised;
        if (netNative > remaining) {
            acceptedGross = _maxGrossForNet(grossNative, remaining, protectionTaxBps());
            (protocolFee, creatorFee, protectionTax, netNative) =
                _feeBreakdown(acceptedGross, protectionTaxBps());
        }

        tokensOut = TopBlastCurveMath.quoteBuy(
            config.virtualNativeReserve, config.virtualTokenReserve, nativeRaised, netNative
        );
    }

    function quoteSell(uint256 tokenAmount)
        public
        view
        returns (uint256 nativeOut, uint256 protocolFee, uint256 creatorFee)
    {
        uint256 grossNative = TopBlastCurveMath.quoteSell(
            config.virtualNativeReserve, config.virtualTokenReserve, nativeRaised, tokenAmount
        );
        protocolFee = (grossNative * TopBlastConstants.PROTOCOL_FEE_BPS) / TopBlastConstants.BPS;
        creatorFee = (grossNative * creatorFeeBps) / TopBlastConstants.BPS;
        nativeOut = grossNative - protocolFee - creatorFee;
    }

    function buy(uint256 minTokensOut, uint256 deadline)
        external
        payable
        nonReentrant
        returns (uint256)
    {
        _enforceLaunchBlock(msg.sender);
        return _buy(msg.sender, minTokensOut, deadline);
    }

    function buyTo(address recipient, uint256 minTokensOut, uint256 deadline)
        external
        payable
        nonReentrant
        returns (uint256)
    {
        if (recipient == address(0)) revert InvalidAmount();
        _enforceLaunchBlock(msg.sender);
        return _buy(recipient, minTokensOut, deadline);
    }

    function buyForCreator(uint256 minTokensOut, uint256 deadline)
        external
        payable
        nonReentrant
        returns (uint256)
    {
        if (msg.sender != factory) revert Unauthorized();
        return _buy(creator, minTokensOut, deadline);
    }

    function sell(uint256 tokenAmount, uint256 minNativeOut, uint256 deadline)
        external
        nonReentrant
        returns (uint256)
    {
        return _sell(payable(msg.sender), tokenAmount, minNativeOut, deadline);
    }

    function sellTo(
        uint256 tokenAmount,
        uint256 minNativeOut,
        uint256 deadline,
        address payable recipient
    ) external nonReentrant returns (uint256) {
        if (recipient == address(0)) revert InvalidAmount();
        return _sell(recipient, tokenAmount, minNativeOut, deadline);
    }

    /// @notice Permissionless and idempotent transition from the curve to its v4 pool.
    /// @dev The curve is marked graduated (state 2) before the adapter call so the hook admits
    ///      the pool the adapter initializes inside this call. It is safe to do so first: the
    ///      call is atomic (any adapter failure reverts the state change with it), buys and sells
    ///      are already closed once the threshold is reached, every entry point is nonReentrant,
    ///      and the curve holds no other claimable balance. State 1 is no longer written; the
    ///      check below stays for curves that might still hold it.
    function graduate() external nonReentrant {
        if (!thresholdReached) revert ThresholdNotReached();
        if (graduationState == 2) return;
        if (graduationState == 1) revert GraduationInProgress();

        address adapter = ITopBlastLaunchFactory(factory).graduationAdapter();
        if (adapter.code.length == 0) revert GraduationUnavailable();

        uint256 nativeAmount = nativeRaised;
        uint256 tokenAmount = IERC20(token).balanceOf(address(this));
        nativeRaised = 0;
        graduationState = 2;
        emit GraduationAttempted(token, adapter);

        IERC20(token).forceApprove(adapter, tokenAmount);
        (address pool, uint256 nativeUsed, uint256 tokenUsed) = ITopBlastGraduationAdapter(adapter)
        .graduate{ value: nativeAmount }(
            token, quote, nativeAmount, tokenAmount
        );
        IERC20(token).forceApprove(adapter, 0);

        if (pool == address(0) || nativeUsed != nativeAmount || tokenUsed != tokenAmount) {
            revert InvalidGraduationResult();
        }

        graduationPool = pool;
        emit Graduated(token, pool, nativeUsed, tokenUsed);
    }

    function protectionTaxBps() public view returns (uint256) {
        uint256 elapsed = block.timestamp - launchedAt;
        if (elapsed >= config.sniperTaxDecaySeconds) return 0;

        return (uint256(config.sniperTaxStartBps) * (config.sniperTaxDecaySeconds - elapsed))
            / config.sniperTaxDecaySeconds;
    }

    function _buy(address recipient, uint256 minTokensOut, uint256 deadline)
        private
        returns (uint256 tokensOut)
    {
        if (thresholdReached) revert CurveClosed();
        if (block.timestamp > deadline) revert Expired();
        if (msg.value == 0 || token == address(0)) revert InvalidAmount();

        uint256 protocolFee;
        uint256 creatorFee;
        uint256 protectionTax;
        uint256 acceptedGross;
        (tokensOut, protocolFee, creatorFee, protectionTax, acceptedGross) = quoteBuy(msg.value);
        if (tokensOut == 0 || tokensOut < minTokensOut) revert SlippageExceeded();

        _enforcePurchaseLimits(recipient, tokensOut);
        uint256 netNative = acceptedGross - protocolFee - creatorFee - protectionTax;
        nativeRaised += netNative;
        protectionTaxAccrued += protectionTax;
        if (nativeRaised == config.graduationThresholdNative) {
            thresholdReached = true;
            emit GraduationThresholdReached(token, nativeRaised);
        }

        IERC20(token).safeTransfer(recipient, tokensOut);
        _depositFees(protocolFee, creatorFee, protectionTax);

        uint256 refund = msg.value - acceptedGross;
        if (refund > 0) payable(recipient).sendValue(refund);
        emit CurveTrade(token, recipient, true, acceptedGross, tokensOut, nativeRaised);
    }

    function _sell(
        address payable recipient,
        uint256 tokenAmount,
        uint256 minNativeOut,
        uint256 deadline
    ) private returns (uint256 nativeOut) {
        if (thresholdReached) revert CurveClosed();
        if (block.timestamp > deadline) revert Expired();
        if (tokenAmount == 0) revert InvalidAmount();

        uint256 protocolFee;
        uint256 creatorFee;
        (nativeOut, protocolFee, creatorFee) = quoteSell(tokenAmount);
        if (nativeOut == 0 || nativeOut < minNativeOut) revert SlippageExceeded();

        uint256 grossNative = nativeOut + protocolFee + creatorFee;
        nativeRaised -= grossNative;
        IERC20(token).safeTransferFrom(msg.sender, address(this), tokenAmount);
        _depositFees(protocolFee, creatorFee, 0);
        recipient.sendValue(nativeOut);
        emit CurveTrade(token, recipient, false, grossNative, tokenAmount, nativeRaised);
    }

    function _depositFees(uint256 protocolFee, uint256 creatorFee, uint256 protectionTax) private {
        if (protocolFee > 0) feeVault.depositProtocolFee{ value: protocolFee }(token);
        if (creatorFee > 0) {
            feeVault.depositCreatorFee{ value: creatorFee }(token, feeRecipient);
        }
        if (protectionTax > 0) {
            feeVault.depositProtectionFee{ value: protectionTax }(token);
        }
    }

    function _enforcePurchaseLimits(address recipient, uint256 tokensOut) private {
        if (
            config.maxWalletBps > 0 && block.timestamp < launchedAt + config.maxWalletWindowSeconds
                && IERC20(token).balanceOf(recipient) + tokensOut
                    > (TopBlastConstants.TOTAL_SUPPLY * config.maxWalletBps) / TopBlastConstants.BPS
        ) revert MaxWalletExceeded();

        if (
            protection.policyId == bytes32(0)
                || block.timestamp >= launchedAt + protection.windowSeconds
        ) return;

        uint256 cumulative = purchasedDuringProtection[recipient] + tokensOut;
        if (
            tokensOut
                    > (TopBlastConstants.TOTAL_SUPPLY * protection.maxBuyBpsPerTransaction)
                        / TopBlastConstants.BPS
                || cumulative
                    > (TopBlastConstants.TOTAL_SUPPLY * protection.maxBuyBpsPerAddress)
                        / TopBlastConstants.BPS
        ) revert BuyLimitExceeded();

        purchasedDuringProtection[recipient] = cumulative;
        emit ProtectedPurchaseRecorded(token, recipient, tokensOut, cumulative);
    }

    function _feeBreakdown(uint256 grossNative, uint256 taxBps)
        private
        view
        returns (uint256 protocolFee, uint256 creatorFee, uint256 protectionTax, uint256 netNative)
    {
        protocolFee = (grossNative * TopBlastConstants.PROTOCOL_FEE_BPS) / TopBlastConstants.BPS;
        creatorFee = (grossNative * creatorFeeBps) / TopBlastConstants.BPS;
        uint256 afterBaseFees = grossNative - protocolFee - creatorFee;
        protectionTax = (afterBaseFees * taxBps) / TopBlastConstants.BPS;
        netNative = afterBaseFees - protectionTax;
    }

    function _maxGrossForNet(uint256 grossLimit, uint256 targetNet, uint256 taxBps)
        private
        view
        returns (uint256)
    {
        uint256 low;
        uint256 high = grossLimit;
        while (low < high) {
            uint256 midpoint = low + (high - low + 1) / 2;
            (,,, uint256 netNative) = _feeBreakdown(midpoint, taxBps);
            if (netNative <= targetNet) low = midpoint;
            else high = midpoint - 1;
        }
        return low;
    }

    function _enforceLaunchBlock(address caller) private view {
        if (block.number == launchedAtBlock && caller != creator) revert Unauthorized();
    }

    function _validateInitialization(
        address factory_,
        address creator_,
        address feeRecipient_,
        address feeVault_,
        uint16 creatorFeeBps_,
        LaunchConfig calldata config_,
        ProtectionConfig calldata protection_
    ) private pure {
        if (
            factory_ == address(0) || creator_ == address(0) || feeRecipient_ == address(0)
                || feeVault_ == address(0)
        ) revert InvalidConfiguration();
        if (
            creatorFeeBps_ > TopBlastConstants.MAX_CREATOR_FEE_BPS
                || config_.graduationThresholdNative == 0 || config_.virtualNativeReserve == 0
                || config_.virtualTokenReserve != TopBlastConstants.TOTAL_SUPPLY
        ) revert InvalidConfiguration();
        if (
            protection_.policyId != bytes32(0)
                && (protection_.windowSeconds == 0
                    || protection_.maxBuyBpsPerTransaction == 0
                    || protection_.maxBuyBpsPerTransaction > protection_.maxBuyBpsPerAddress
                    || protection_.maxBuyBpsPerAddress > TopBlastConstants.BPS)
        ) revert InvalidConfiguration();
    }
}
