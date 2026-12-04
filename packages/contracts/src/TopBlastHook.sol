// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { IPoolManager } from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import { IHooks } from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import { Hooks } from "@uniswap/v4-core/src/libraries/Hooks.sol";
import { SafeCast } from "@uniswap/v4-core/src/libraries/SafeCast.sol";
import { BalanceDelta } from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {
    BeforeSwapDelta,
    BeforeSwapDeltaLibrary,
    toBeforeSwapDelta
} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import { Currency } from "@uniswap/v4-core/src/types/Currency.sol";
import { PoolId, PoolIdLibrary } from "@uniswap/v4-core/src/types/PoolId.sol";
import { PoolKey } from "@uniswap/v4-core/src/types/PoolKey.sol";
import { SwapParams } from "@uniswap/v4-core/src/types/PoolOperation.sol";
import { BaseHook } from "@uniswap/v4-periphery/src/utils/BaseHook.sol";

import { ITopBlastFeeVault } from "./interfaces/ITopBlastFeeVault.sol";
import { ITopBlastLaunchFactory } from "./interfaces/ITopBlastLaunchFactory.sol";
import { TopBlastConstants } from "./libraries/TopBlastConstants.sol";

interface ITopBlastHookCurve {
    function quote() external view returns (address);
    function creatorFeeBps() external view returns (uint16);
    function feeRecipient() external view returns (address);
    function graduationState() external view returns (uint8);
}

interface ITopBlastHookVault is ITopBlastFeeVault {
    function hook() external view returns (address);
}

interface ITopBlastHookGraduationAdapter {
    function positionManager() external view returns (address);
    function hook() external view returns (address);
    function lpFee() external view returns (uint24);
    function tickSpacing() external view returns (int24);
}

/// @notice Admits only graduated Topblast pools and accounts for post-graduation fees.
contract TopBlastHook is BaseHook {
    using PoolIdLibrary for PoolKey;
    using SafeCast for uint256;
    using SafeERC20 for IERC20;

    error InvalidPool();
    error PoolNotRegistered();
    error WiringIncomplete();

    event TopBlastPoolRegistered(
        bytes32 indexed poolId, address indexed token, address indexed quote
    );

    /// @dev Curve.graduate() sets state 1 before calling the adapter and 2 after the pool
    ///      is seeded, so the graduation's own pool is initialized while the curve is at 1.
    uint8 public constant GRADUATION_STATE_GRADUATING = 1;
    uint8 public constant GRADUATION_STATE_GRADUATED = 2;

    ITopBlastLaunchFactory public immutable factory;
    ITopBlastHookVault public immutable feeVault;
    mapping(PoolId poolId => address token) public tokenForPool;
    mapping(PoolId poolId => address quote) public quoteForPool;

    constructor(IPoolManager manager, address factory_, address feeVault_) BaseHook(manager) {
        if (factory_.code.length == 0 || feeVault_.code.length == 0) revert WiringIncomplete();
        factory = ITopBlastLaunchFactory(factory_);
        feeVault = ITopBlastHookVault(feeVault_);
    }

    function getHookPermissions()
        public
        pure
        override
        returns (Hooks.Permissions memory permissions)
    {
        permissions.beforeInitialize = true;
        permissions.beforeSwap = true;
        permissions.afterSwap = true;
        permissions.beforeSwapReturnDelta = true;
        permissions.afterSwapReturnDelta = true;
    }

    function wiringComplete() public view returns (bool) {
        return feeVault.hook() == address(this);
    }

    function _beforeInitialize(address sender, PoolKey calldata key, uint160)
        internal
        override
        returns (bytes4)
    {
        if (!wiringComplete()) revert WiringIncomplete();
        (address token, address quote) = _validatePool(sender, key);
        PoolId poolId = key.toId();
        tokenForPool[poolId] = token;
        quoteForPool[poolId] = quote;
        emit TopBlastPoolRegistered(PoolId.unwrap(poolId), token, quote);
        return IHooks.beforeInitialize.selector;
    }

    function _beforeSwap(address, PoolKey calldata key, SwapParams calldata params, bytes calldata)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        (address token, address quote) = _registeredPool(key);
        bool specifiedIsCurrency0 = (params.amountSpecified < 0) == params.zeroForOne;
        address specified = Currency.unwrap(specifiedIsCurrency0 ? key.currency0 : key.currency1);
        if (specified != quote) {
            return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
        }

        uint256 totalFee = _collectFees(token, quote, _absolute(params.amountSpecified));
        return (IHooks.beforeSwap.selector, toBeforeSwapDelta(totalFee.toInt128(), 0), 0);
    }

    function _afterSwap(
        address,
        PoolKey calldata key,
        SwapParams calldata params,
        BalanceDelta delta,
        bytes calldata
    ) internal override returns (bytes4, int128) {
        (address token, address quote) = _registeredPool(key);
        bool specifiedIsCurrency0 = (params.amountSpecified < 0) == params.zeroForOne;
        address specified = Currency.unwrap(specifiedIsCurrency0 ? key.currency0 : key.currency1);
        if (specified == quote) return (IHooks.afterSwap.selector, 0);

        int128 quoteDelta =
            quote == Currency.unwrap(key.currency0) ? delta.amount0() : delta.amount1();
        uint256 totalFee = _collectFees(token, quote, _absolute(quoteDelta));
        return (IHooks.afterSwap.selector, totalFee.toInt128());
    }

    function _collectFees(address token, address quote, uint256 quoteAmount)
        private
        returns (uint256 totalFee)
    {
        address curve = factory.curveForToken(token);
        uint256 protocolFee =
            (quoteAmount * TopBlastConstants.PROTOCOL_FEE_BPS) / TopBlastConstants.BPS;
        uint256 creatorFee =
            (quoteAmount * ITopBlastHookCurve(curve).creatorFeeBps()) / TopBlastConstants.BPS;
        totalFee = protocolFee + creatorFee;
        if (totalFee == 0) return 0;

        poolManager.take(Currency.wrap(quote), address(this), totalFee);
        if (quote != address(0)) revert InvalidPool();
        if (protocolFee > 0) feeVault.depositProtocolFee{ value: protocolFee }(token);
        if (creatorFee > 0) {
            feeVault.depositCreatorFee{ value: creatorFee }(
                token, ITopBlastHookCurve(curve).feeRecipient()
            );
        }
    }

    function _registeredPool(PoolKey calldata key)
        private
        view
        returns (address token, address quote)
    {
        PoolId poolId = key.toId();
        token = tokenForPool[poolId];
        quote = quoteForPool[poolId];
        if (token == address(0)) revert PoolNotRegistered();
    }

    function _validatePool(address sender, PoolKey calldata key)
        private
        view
        returns (address token, address quote)
    {
        address currency0 = Currency.unwrap(key.currency0);
        address currency1 = Currency.unwrap(key.currency1);
        address curve0 = currency0 == address(0) ? address(0) : factory.curveForToken(currency0);
        address curve1 = currency1 == address(0) ? address(0) : factory.curveForToken(currency1);
        if ((curve0 == address(0)) == (curve1 == address(0))) revert InvalidPool();

        (token, quote) = curve0 != address(0) ? (currency0, currency1) : (currency1, currency0);
        address curve = curve0 != address(0) ? curve0 : curve1;
        if (ITopBlastHookCurve(curve).quote() != quote || quote != address(0)) {
            revert InvalidPool();
        }

        uint8 state = ITopBlastHookCurve(curve).graduationState();
        if (state == GRADUATION_STATE_GRADUATED) return (token, quote);
        if (state != GRADUATION_STATE_GRADUATING || !_isGraduationPoolInit(sender, key)) {
            revert InvalidPool();
        }
    }

    /// @dev During graduation only the adapter's own pool may be created: initialized by the
    ///      adapter's PositionManager, through this hook, with the adapter's fee and spacing.
    function _isGraduationPoolInit(address sender, PoolKey calldata key)
        private
        view
        returns (bool)
    {
        address adapter = factory.graduationAdapter();
        if (adapter.code.length == 0) return false;
        ITopBlastHookGraduationAdapter graduation = ITopBlastHookGraduationAdapter(adapter);
        return sender == graduation.positionManager() && graduation.hook() == address(this)
            && address(key.hooks) == address(this) && key.fee == graduation.lpFee()
            && key.tickSpacing == graduation.tickSpacing();
    }

    function _absolute(int256 value) private pure returns (uint256) {
        return value < 0 ? uint256(-value) : uint256(value);
    }

    receive() external payable { }
}
