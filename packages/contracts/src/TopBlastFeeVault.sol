// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Initializable } from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {
    Ownable2StepUpgradeable
} from "@openzeppelin/contracts-upgradeable/access/Ownable2StepUpgradeable.sol";
import { Address } from "@openzeppelin/contracts/utils/Address.sol";
import {
    ReentrancyGuardTransient
} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";

import { TopBlastConstants } from "./libraries/TopBlastConstants.sol";

/// @notice Accounts for creator, treasury, and buyback fees without mixing balances.
contract TopBlastFeeVault is Initializable, Ownable2StepUpgradeable, ReentrancyGuardTransient {
    using Address for address payable;

    error InvalidAddress();
    error InvalidAmount();
    error UnauthorizedDepositor();
    error UnauthorizedBuybackOperator();
    error UnauthorizedFactory();
    error InsufficientBalance();
    error BuybackCapExceeded();

    event DepositorUpdated(address indexed depositor, bool authorized);
    event HookUpdated(address indexed previousHook, address indexed newHook);
    event FactoryUpdated(address indexed factory);
    event TreasuryUpdated(address indexed previousTreasury, address indexed newTreasury);
    event BuybackOperatorUpdated(address indexed operator, uint256 withdrawalCap);
    event CreatorFeeDeposited(address indexed token, address indexed creator, uint256 amount);
    event ProtocolFeeDeposited(
        address indexed token, uint256 treasuryAmount, uint256 buybackAmount
    );
    event ProtectionFeeDeposited(address indexed token, uint256 amount);
    event CreatorFeeClaimed(address indexed creator, address indexed recipient, uint256 amount);
    event TreasuryFeeClaimed(address indexed recipient, uint256 amount);
    event BuybackFeeClaimed(address indexed operator, address indexed recipient, uint256 amount);
    event SurplusSwept(address indexed treasury, uint256 amount);

    mapping(address depositor => bool authorized) public isDepositor;
    mapping(address creator => uint256 amount) public creatorBalance;

    address public treasury;
    address public hook;
    address public factory;
    address public buybackOperator;
    uint256 public buybackWithdrawalCap;
    uint256 public treasuryBalance;
    uint256 public buybackBalance;
    uint256 public protectionBalance;
    uint256 public totalCreatorBalance;

    constructor() {
        _disableInitializers();
    }

    function initialize(address initialOwner, address initialTreasury) external initializer {
        if (initialOwner == address(0) || initialTreasury == address(0)) {
            revert InvalidAddress();
        }

        __Ownable_init(initialOwner);
        __Ownable2Step_init();
        treasury = initialTreasury;
    }

    function setDepositor(address depositor, bool authorized) external onlyOwner {
        if (depositor == address(0)) revert InvalidAddress();

        isDepositor[depositor] = authorized;
        emit DepositorUpdated(depositor, authorized);
    }

    function setHook(address newHook) external onlyOwner {
        if (newHook == address(0)) revert InvalidAddress();

        address previousHook = hook;
        hook = newHook;
        emit HookUpdated(previousHook, newHook);
    }

    function setFactory(address newFactory) external onlyOwner {
        if (newFactory.code.length == 0) revert InvalidAddress();
        if (factory != address(0)) revert UnauthorizedFactory();

        factory = newFactory;
        emit FactoryUpdated(newFactory);
    }

    function registerCurve(address curve) external {
        if (msg.sender != factory) revert UnauthorizedFactory();
        if (curve.code.length == 0) revert InvalidAddress();

        isDepositor[curve] = true;
        emit DepositorUpdated(curve, true);
    }

    function setTreasury(address newTreasury) external onlyOwner {
        if (newTreasury == address(0)) revert InvalidAddress();

        address previousTreasury = treasury;
        treasury = newTreasury;
        emit TreasuryUpdated(previousTreasury, newTreasury);
    }

    function setBuybackOperator(address operator, uint256 withdrawalCap) external onlyOwner {
        if (operator == address(0) || withdrawalCap == 0) revert InvalidAddress();

        buybackOperator = operator;
        buybackWithdrawalCap = withdrawalCap;
        emit BuybackOperatorUpdated(operator, withdrawalCap);
    }

    function depositCreatorFee(address token, address creator) external payable {
        _requireDepositor();
        if (token == address(0) || creator == address(0) || msg.value == 0) {
            revert InvalidAmount();
        }

        creatorBalance[creator] += msg.value;
        totalCreatorBalance += msg.value;
        emit CreatorFeeDeposited(token, creator, msg.value);
    }

    function depositProtocolFee(address token) external payable {
        _requireDepositor();
        if (token == address(0) || msg.value == 0) revert InvalidAmount();

        uint256 buybackAmount =
            (msg.value * TopBlastConstants.BUYBACK_BPS_OF_PROTOCOL) / TopBlastConstants.BPS;
        uint256 treasuryAmount = msg.value - buybackAmount;
        buybackBalance += buybackAmount;
        treasuryBalance += treasuryAmount;
        emit ProtocolFeeDeposited(token, treasuryAmount, buybackAmount);
    }

    function depositProtectionFee(address token) external payable {
        _requireDepositor();
        if (token == address(0) || msg.value == 0) revert InvalidAmount();

        protectionBalance += msg.value;
        emit ProtectionFeeDeposited(token, msg.value);
    }

    function claimCreatorFee(address payable recipient) external nonReentrant {
        if (recipient == address(0)) revert InvalidAddress();

        uint256 amount = creatorBalance[msg.sender];
        if (amount == 0) revert InsufficientBalance();

        creatorBalance[msg.sender] = 0;
        totalCreatorBalance -= amount;
        recipient.sendValue(amount);
        emit CreatorFeeClaimed(msg.sender, recipient, amount);
    }

    function claimTreasuryFee(uint256 amount) external nonReentrant {
        if (msg.sender != treasury) revert OwnableUnauthorizedAccount(msg.sender);
        if (amount == 0 || amount > treasuryBalance) revert InsufficientBalance();

        treasuryBalance -= amount;
        payable(treasury).sendValue(amount);
        emit TreasuryFeeClaimed(treasury, amount);
    }

    function claimBuybackFee(address payable recipient, uint256 amount) external nonReentrant {
        if (msg.sender != buybackOperator) revert UnauthorizedBuybackOperator();
        if (recipient == address(0) || amount == 0) revert InvalidAmount();
        if (amount > buybackWithdrawalCap) revert BuybackCapExceeded();
        if (amount > buybackBalance) revert InsufficientBalance();

        buybackBalance -= amount;
        recipient.sendValue(amount);
        emit BuybackFeeClaimed(msg.sender, recipient, amount);
    }

    function accountedBalance() public view returns (uint256) {
        return totalCreatorBalance + treasuryBalance + buybackBalance + protectionBalance;
    }

    function surplusBalance() public view returns (uint256) {
        uint256 accounted = accountedBalance();
        return address(this).balance > accounted ? address(this).balance - accounted : 0;
    }

    function sweepSurplus() external onlyOwner nonReentrant {
        uint256 amount = surplusBalance();
        if (amount == 0) revert InsufficientBalance();

        payable(treasury).sendValue(amount);
        emit SurplusSwept(treasury, amount);
    }

    function _requireDepositor() private view {
        if (!isDepositor[msg.sender] && msg.sender != hook) revert UnauthorizedDepositor();
    }

    receive() external payable { }
}
