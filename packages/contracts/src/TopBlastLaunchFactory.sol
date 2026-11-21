// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Initializable } from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {
    Ownable2StepUpgradeable
} from "@openzeppelin/contracts-upgradeable/access/Ownable2StepUpgradeable.sol";
import {
    ReentrancyGuardTransient
} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import { Address } from "@openzeppelin/contracts/utils/Address.sol";

import { TopBlastChainConfig } from "./TopBlastChainConfig.sol";
import { TopBlastCurve } from "./TopBlastCurve.sol";
import { TopBlastCurveDeployer } from "./TopBlastCurveDeployer.sol";
import { TopBlastProtectionPolicyRegistry } from "./TopBlastProtectionPolicyRegistry.sol";
import { TopBlastQuoteRegistry } from "./TopBlastQuoteRegistry.sol";
import { ITopBlastFeeVault } from "./interfaces/ITopBlastFeeVault.sol";
import { ITopBlastTokenDeployer } from "./interfaces/ITopBlastTokenDeployer.sol";
import { TopBlastConstants } from "./libraries/TopBlastConstants.sol";
import { LaunchConfig, LaunchParams, ProtectionConfig } from "./libraries/TopBlastTypes.sol";

/// @notice Validates and atomically creates Topblast token and curve pairs.
contract TopBlastLaunchFactory is Initializable, Ownable2StepUpgradeable, ReentrancyGuardTransient {
    using Address for address payable;

    error InvalidAddress();
    error InvalidLaunch();
    error FactoryAlreadyActive();
    error FactoryNotActive();
    error WiringIncomplete(uint256 actual, uint256 required);
    error UnsupportedQuote();

    event GraduationAdapterUpdated(address indexed adapter);
    event SwapRouterUpdated(address indexed router);
    event FactoryActivated(uint256 wiringStatus);
    event TokenLaunched(
        address indexed token,
        address indexed curve,
        address indexed creator,
        string symbol,
        bytes32 launchId
    );

    TopBlastChainConfig public chainConfig;
    TopBlastQuoteRegistry public quoteRegistry;
    TopBlastProtectionPolicyRegistry public protectionRegistry;
    ITopBlastFeeVault public feeVault;
    ITopBlastTokenDeployer public tokenDeployer;
    TopBlastCurveDeployer public curveDeployer;
    address public graduationAdapter;
    address public swapRouter;
    bool public active;

    uint256 public constant TOKEN_DEPLOYER_WIRED = 1 << 0;
    uint256 public constant CURVE_DEPLOYER_WIRED = 1 << 1;
    uint256 public constant FEE_VAULT_FACTORY_WIRED = 1 << 2;
    uint256 public constant GRADUATION_ADAPTER_WIRED = 1 << 3;
    uint256 public constant HOOK_WIRED = 1 << 4;
    uint256 public constant SWAP_ROUTER_WIRED = 1 << 5;
    uint256 public constant REQUIRED_WIRING = (1 << 6) - 1;

    mapping(address token => address curve) public curveForToken;
    mapping(address curve => address token) public tokenForCurve;
    mapping(address curve => bool registered) public isCurve;

    constructor() {
        _disableInitializers();
    }

    function initialize(
        address initialOwner,
        address chainConfig_,
        address quoteRegistry_,
        address protectionRegistry_,
        address feeVault_,
        address tokenDeployer_,
        address curveDeployer_
    ) external initializer {
        if (
            initialOwner == address(0) || chainConfig_.code.length == 0
                || quoteRegistry_.code.length == 0 || protectionRegistry_.code.length == 0
                || feeVault_.code.length == 0 || tokenDeployer_.code.length == 0
                || curveDeployer_.code.length == 0
        ) revert InvalidAddress();

        __Ownable_init(initialOwner);
        __Ownable2Step_init();
        chainConfig = TopBlastChainConfig(chainConfig_);
        quoteRegistry = TopBlastQuoteRegistry(quoteRegistry_);
        protectionRegistry = TopBlastProtectionPolicyRegistry(protectionRegistry_);
        feeVault = ITopBlastFeeVault(feeVault_);
        tokenDeployer = ITopBlastTokenDeployer(tokenDeployer_);
        curveDeployer = TopBlastCurveDeployer(curveDeployer_);
    }

    function setGraduationAdapter(address adapter) external onlyOwner {
        if (active) revert FactoryAlreadyActive();
        if (adapter.code.length == 0) revert InvalidAddress();
        graduationAdapter = adapter;
        emit GraduationAdapterUpdated(adapter);
    }

    function setSwapRouter(address router) external onlyOwner {
        if (active) revert FactoryAlreadyActive();
        if (router.code.length == 0) revert InvalidAddress();
        swapRouter = router;
        emit SwapRouterUpdated(router);
    }

    function wiringStatus() public view returns (uint256 status) {
        if (tokenDeployer.factory() == address(this)) status |= TOKEN_DEPLOYER_WIRED;
        if (curveDeployer.factory() == address(this)) status |= CURVE_DEPLOYER_WIRED;
        if (feeVault.factory() == address(this)) status |= FEE_VAULT_FACTORY_WIRED;
        if (_pointsToFactory(graduationAdapter)) status |= GRADUATION_ADAPTER_WIRED;
        if (_hookIsWired()) status |= HOOK_WIRED;
        if (_pointsToFactory(swapRouter)) status |= SWAP_ROUTER_WIRED;
    }

    function activate() external onlyOwner {
        if (active) revert FactoryAlreadyActive();
        uint256 status = wiringStatus();
        if (status != REQUIRED_WIRING) revert WiringIncomplete(status, REQUIRED_WIRING);

        active = true;
        emit FactoryActivated(status);
    }

    function launch(LaunchParams calldata params, bytes32 imageHash, bytes32 userSalt)
        external
        payable
        nonReentrant
        returns (address token, address curve)
    {
        if (!active) revert FactoryNotActive();
        LaunchConfig memory config = chainConfig.launchConfig();
        _validateLaunch(params, config);

        bytes32 launchId = keccak256(abi.encode(msg.sender, userSalt, params.symbol));
        (token, curve) = _deployPair(params, imageHash, launchId, config);
        _registerPair(token, curve);
        _settleLaunch(curve, params, config.launchFeeNative);

        emit TokenLaunched(token, curve, msg.sender, params.symbol, launchId);
    }

    function _deployPair(
        LaunchParams calldata params,
        bytes32 imageHash,
        bytes32 launchId,
        LaunchConfig memory config
    ) private returns (address token, address curve) {
        curve = curveDeployer.deploy(
            keccak256(abi.encode("TOPBLAST_CURVE", launchId)),
            _curveInitializer(msg.sender, params, config)
        );
        token = tokenDeployer.deploy(
            keccak256(abi.encode("TOPBLAST_TOKEN", launchId)),
            params.name,
            params.symbol,
            params.metadataURI,
            imageHash,
            curve
        );
    }

    function _registerPair(address token, address curve) private {
        TopBlastCurve(payable(curve)).initializeToken(token);
        feeVault.registerCurve(curve);
        curveForToken[token] = curve;
        tokenForCurve[curve] = token;
        isCurve[curve] = true;
    }

    function _settleLaunch(address curve, LaunchParams calldata params, uint256 launchFee) private {
        if (launchFee > 0) payable(chainConfig.treasury()).sendValue(launchFee);
        if (params.openingBuyNative == 0) return;

        TopBlastCurve(payable(curve)).buyForCreator{ value: params.openingBuyNative }(
            params.openingBuyMinTokens, block.timestamp
        );
    }

    function _curveInitializer(
        address creator,
        LaunchParams calldata params,
        LaunchConfig memory config
    ) private view returns (bytes memory) {
        ProtectionConfig memory protection = _activeProtection(config);
        return abi.encodeCall(
            TopBlastCurve.initialize,
            (
                address(this),
                creator,
                params.quote,
                params.feeRecipient,
                address(feeVault),
                params.creatorFeeBps,
                config,
                params.feeDestination,
                protection
            )
        );
    }

    function _activeProtection(LaunchConfig memory config)
        private
        view
        returns (ProtectionConfig memory protection)
    {
        bytes32 policyId = protectionRegistry.activePolicyId();
        if (policyId == bytes32(0)) return protection;

        (
            uint32 windowSeconds,
            uint16 initialTaxBps,
            uint16 maxBuyBpsPerTransaction,
            uint16 maxBuyBpsPerAddress,
            bool enabled
        ) = protectionRegistry.policies(policyId);
        if (
            !enabled || windowSeconds != config.sniperTaxDecaySeconds
                || initialTaxBps != config.sniperTaxStartBps
        ) revert InvalidLaunch();

        return ProtectionConfig({
            policyId: policyId,
            windowSeconds: windowSeconds,
            maxBuyBpsPerTransaction: maxBuyBpsPerTransaction,
            maxBuyBpsPerAddress: maxBuyBpsPerAddress
        });
    }

    function _validateLaunch(LaunchParams calldata params, LaunchConfig memory config)
        private
        view
    {
        if (
            bytes(params.name).length == 0 || bytes(params.symbol).length == 0
                || bytes(params.metadataURI).length == 0 || params.feeRecipient == address(0)
                || params.creatorFeeBps > TopBlastConstants.MAX_CREATOR_FEE_BPS
                || msg.value != config.launchFeeNative + params.openingBuyNative
        ) revert InvalidLaunch();
        if (!quoteRegistry.isSupported(params.quote)) revert UnsupportedQuote();
    }

    function _pointsToFactory(address component) private view returns (bool) {
        if (component.code.length == 0) return false;
        (bool success, bytes memory result) =
            component.staticcall(abi.encodeWithSignature("factory()"));
        return success && result.length == 32 && abi.decode(result, (address)) == address(this);
    }

    function _hookIsWired() private view returns (bool) {
        address configuredHook = feeVault.hook();
        if (!_pointsToFactory(configuredHook)) return false;
        (bool success, bytes memory result) =
            configuredHook.staticcall(abi.encodeWithSignature("feeVault()"));
        return success && result.length == 32 && abi.decode(result, (address)) == address(feeVault);
    }
}
