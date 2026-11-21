// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { IERC721 } from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import { Address } from "@openzeppelin/contracts/utils/Address.sol";
import { IHooks } from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import { Currency } from "@uniswap/v4-core/src/types/Currency.sol";
import { PoolId, PoolIdLibrary } from "@uniswap/v4-core/src/types/PoolId.sol";
import { PoolKey } from "@uniswap/v4-core/src/types/PoolKey.sol";
import { SafeCast } from "@uniswap/v4-core/src/libraries/SafeCast.sol";
import { TickMath } from "@uniswap/v4-core/src/libraries/TickMath.sol";
import { Actions } from "@uniswap/v4-periphery/src/libraries/Actions.sol";
import { ActionConstants } from "@uniswap/v4-periphery/src/libraries/ActionConstants.sol";
import { LiquidityAmounts } from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import { IPositionManager } from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import { IAllowanceTransfer } from "permit2/src/interfaces/IAllowanceTransfer.sol";

import { ITopBlastGraduationAdapter } from "./interfaces/ITopBlastGraduationAdapter.sol";
import { ITopBlastLaunchFactory } from "./interfaces/ITopBlastLaunchFactory.sol";
import { TopBlastGraduationMath } from "./libraries/TopBlastGraduationMath.sol";

interface ITopBlastGraduatingCurve {
    function quote() external view returns (address);
}

/// @notice Seeds a full-range v4 pool and permanently burns its LP position.
contract TopBlastV4GraduationAdapter is ITopBlastGraduationAdapter {
    using Address for address payable;
    using PoolIdLibrary for PoolKey;
    using SafeCast for uint256;
    using SafeERC20 for IERC20;

    error InvalidConfiguration();
    error InvalidGraduation();
    error Unauthorized();
    error UnsupportedQuote();

    event PositionBurned(
        address indexed token,
        uint256 indexed positionId,
        uint256 burnedTokens,
        uint256 nativeRefund
    );

    struct MintPlan {
        PoolKey key;
        uint160 sqrtPriceX96;
        int24 tickLower;
        int24 tickUpper;
        uint128 liquidity;
        uint256 amount0;
        uint256 amount1;
    }

    address public constant DEAD = 0x000000000000000000000000000000000000dEaD;
    uint256 public constant LP_SHARE_NUMERATOR = 5;
    uint256 public constant LP_SHARE_DENOMINATOR = 7;

    ITopBlastLaunchFactory public immutable factory;
    IPositionManager public immutable positionManager;
    IAllowanceTransfer public immutable permit2;
    IHooks public immutable hook;
    address payable public immutable treasury;
    uint24 public immutable lpFee;
    int24 public immutable tickSpacing;

    constructor(
        address factory_,
        address positionManager_,
        address permit2_,
        address hook_,
        address payable treasury_,
        uint24 lpFee_,
        int24 tickSpacing_
    ) {
        if (
            factory_.code.length == 0 || positionManager_.code.length == 0
                || permit2_.code.length == 0 || hook_ == address(0) || treasury_ == address(0)
                || tickSpacing_ <= 0
        ) revert InvalidConfiguration();

        factory = ITopBlastLaunchFactory(factory_);
        positionManager = IPositionManager(positionManager_);
        permit2 = IAllowanceTransfer(permit2_);
        hook = IHooks(hook_);
        treasury = treasury_;
        lpFee = lpFee_;
        tickSpacing = tickSpacing_;
    }

    function graduate(address token, address quote, uint256 quoteAmount, uint256 tokenAmount)
        external
        payable
        returns (address pool, uint256 quoteUsed, uint256 tokenUsed)
    {
        if (factory.curveForToken(token) != msg.sender) revert Unauthorized();
        if (
            ITopBlastGraduatingCurve(msg.sender).quote() != quote || quoteAmount == 0
                || tokenAmount == 0 || msg.value != quoteAmount
                || address(this).balance < quoteAmount
        ) revert InvalidGraduation();
        if (quote != address(0)) revert UnsupportedQuote();

        IERC20(token).safeTransferFrom(msg.sender, address(this), tokenAmount);
        MintPlan memory plan = _buildPlan(token, tokenAmount, quoteAmount);
        uint256 positionId = _mintPosition(token, tokenAmount, quoteAmount, plan);
        _burnPositionAndResiduals(token, positionId);

        PoolId poolId = plan.key.toId();
        pool = address(uint160(uint256(PoolId.unwrap(poolId))));
        if (pool == address(0)) revert InvalidGraduation();
        return (pool, quoteAmount, tokenAmount);
    }

    function liquidityTokenAmount(uint256 remainingTokens) public pure returns (uint256) {
        return (remainingTokens * LP_SHARE_NUMERATOR) / LP_SHARE_DENOMINATOR;
    }

    function _buildPlan(address token, uint256 tokenAmount, uint256 quoteAmount)
        private
        view
        returns (MintPlan memory plan)
    {
        (address currency0, address currency1) =
            TopBlastGraduationMath.orderCurrencies(token, address(0));
        uint256 lpTokens = liquidityTokenAmount(tokenAmount);
        plan.key = PoolKey({
            currency0: Currency.wrap(currency0),
            currency1: Currency.wrap(currency1),
            fee: lpFee,
            tickSpacing: tickSpacing,
            hooks: hook
        });
        plan.sqrtPriceX96 =
            TopBlastGraduationMath.sqrtPriceX96(token, address(0), lpTokens, quoteAmount);
        plan.tickLower = TickMath.minUsableTick(tickSpacing);
        plan.tickUpper = TickMath.maxUsableTick(tickSpacing);
        plan.amount0 = currency0 == token ? lpTokens : quoteAmount;
        plan.amount1 = currency0 == token ? quoteAmount : lpTokens;
        plan.liquidity = LiquidityAmounts.getLiquidityForAmounts(
            plan.sqrtPriceX96,
            TickMath.getSqrtPriceAtTick(plan.tickLower),
            TickMath.getSqrtPriceAtTick(plan.tickUpper),
            plan.amount0,
            plan.amount1
        );
        if (plan.liquidity == 0) revert InvalidGraduation();
    }

    function _mintPosition(
        address token,
        uint256 tokenAmount,
        uint256 quoteAmount,
        MintPlan memory plan
    ) private returns (uint256 positionId) {
        IERC20(token).forceApprove(address(permit2), tokenAmount);
        permit2.approve(token, address(positionManager), tokenAmount.toUint160(), type(uint48).max);

        positionId = positionManager.nextTokenId();
        positionManager.initializePool(plan.key, plan.sqrtPriceX96);
        positionManager.modifyLiquidities{ value: quoteAmount }(_mintActions(plan), block.timestamp);

        permit2.approve(token, address(positionManager), 0, 0);
        IERC20(token).forceApprove(address(permit2), 0);
    }

    function _mintActions(MintPlan memory plan) private view returns (bytes memory) {
        bytes memory actions = abi.encodePacked(
            bytes1(uint8(Actions.MINT_POSITION)),
            bytes1(uint8(Actions.CLOSE_CURRENCY)),
            bytes1(uint8(Actions.CLOSE_CURRENCY)),
            bytes1(uint8(Actions.SWEEP)),
            bytes1(uint8(Actions.SWEEP))
        );
        bytes[] memory params = new bytes[](5);
        params[0] = abi.encode(
            plan.key,
            plan.tickLower,
            plan.tickUpper,
            plan.liquidity,
            plan.amount0.toUint128(),
            plan.amount1.toUint128(),
            address(this),
            bytes("")
        );
        params[1] = abi.encode(plan.key.currency0);
        params[2] = abi.encode(plan.key.currency1);
        params[3] = abi.encode(plan.key.currency0, ActionConstants.MSG_SENDER);
        params[4] = abi.encode(plan.key.currency1, ActionConstants.MSG_SENDER);
        return abi.encode(actions, params);
    }

    function _burnPositionAndResiduals(address token, uint256 positionId) private {
        IERC721(address(positionManager)).transferFrom(address(this), DEAD, positionId);

        uint256 burnedTokens = IERC20(token).balanceOf(address(this));
        if (burnedTokens > 0) IERC20(token).safeTransfer(DEAD, burnedTokens);

        uint256 nativeRefund = address(this).balance;
        if (nativeRefund > 0) treasury.sendValue(nativeRefund);
        emit PositionBurned(token, positionId, burnedTokens, nativeRefund);
    }

    receive() external payable { }
}
