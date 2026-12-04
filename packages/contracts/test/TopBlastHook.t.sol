// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { ERC1967Proxy } from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import { IPoolManager } from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import { IHooks } from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import { Hooks } from "@uniswap/v4-core/src/libraries/Hooks.sol";
import { Currency } from "@uniswap/v4-core/src/types/Currency.sol";
import { PoolId, PoolIdLibrary } from "@uniswap/v4-core/src/types/PoolId.sol";
import { PoolKey } from "@uniswap/v4-core/src/types/PoolKey.sol";
import { SwapParams } from "@uniswap/v4-core/src/types/PoolOperation.sol";
import { HookMiner } from "@uniswap/v4-periphery/src/utils/HookMiner.sol";

import { TopBlastFeeVault } from "../src/TopBlastFeeVault.sol";
import { TopBlastHook } from "../src/TopBlastHook.sol";

contract MockHookPoolManager {
    function beforeInitialize(TopBlastHook hook, PoolKey calldata key) external {
        hook.beforeInitialize(address(this), key, 1 << 96);
    }

    function beforeInitializeFrom(TopBlastHook hook, address sender, PoolKey calldata key)
        external
    {
        hook.beforeInitialize(sender, key, 1 << 96);
    }

    function beforeSwap(TopBlastHook hook, PoolKey calldata key, SwapParams calldata params)
        external
    {
        hook.beforeSwap(address(this), key, params, bytes(""));
    }

    function take(Currency, address recipient, uint256 amount) external {
        (bool sent,) = payable(recipient).call{ value: amount }("");
        require(sent, "send");
    }

    receive() external payable { }
}

contract MockHookFactory {
    mapping(address token => address curve) public curveForToken;
    address public graduationAdapter;

    function register(address token, address curve) external {
        curveForToken[token] = curve;
    }

    function setGraduationAdapter(address adapter) external {
        graduationAdapter = adapter;
    }
}

contract MockHookGraduationAdapter {
    address public positionManager;
    address public hook;
    uint24 public lpFee;
    int24 public tickSpacing;

    constructor(address positionManager_, uint24 lpFee_, int24 tickSpacing_) {
        positionManager = positionManager_;
        lpFee = lpFee_;
        tickSpacing = tickSpacing_;
    }

    function setHook(address hook_) external {
        hook = hook_;
    }
}

contract MockHookCurve {
    address public quote;
    address public feeRecipient = address(0xC0FFEE);
    uint16 public creatorFeeBps = 500;
    uint8 public graduationState;

    function setGraduationState(uint8 state) external {
        graduationState = state;
    }
}

contract TopBlastHookTest is Test {
    using PoolIdLibrary for PoolKey;

    address private constant TOKEN = address(0xBEEF);
    address private constant POSITION_MANAGER = address(0x9051);
    uint24 private constant LP_FEE = 0;
    int24 private constant TICK_SPACING = 60;

    MockHookPoolManager private manager;
    MockHookFactory private factory;
    MockHookCurve private curve;
    TopBlastFeeVault private vault;
    TopBlastHook private hook;
    MockHookGraduationAdapter private adapter;

    function setUp() external {
        manager = new MockHookPoolManager();
        factory = new MockHookFactory();
        curve = new MockHookCurve();
        curve.setGraduationState(2);
        factory.register(TOKEN, address(curve));
        vault = _deployVault();
        hook = _mineAndDeployHook();
        adapter = new MockHookGraduationAdapter(POSITION_MANAGER, LP_FEE, TICK_SPACING);
        adapter.setHook(address(hook));
        factory.setGraduationAdapter(address(adapter));
    }

    function testMinedAddressMatchesDeclaredPermissions() external view {
        uint160 expectedFlags = _permissionFlags();
        assertEq(uint160(address(hook)) & Hooks.ALL_HOOK_MASK, expectedFlags);
    }

    function testPoolRegistrationFailsBeforeVaultWiring() external {
        vm.expectRevert(TopBlastHook.WiringIncomplete.selector);
        manager.beforeInitialize(hook, _poolKey());
    }

    function testRegistersGraduatedPoolAfterVaultWiring() external {
        vault.setHook(address(hook));
        PoolKey memory key = _poolKey();

        manager.beforeInitialize(hook, key);

        PoolId poolId = key.toId();
        assertEq(hook.tokenForPool(poolId), TOKEN);
        assertEq(hook.quoteForPool(poolId), address(0));
        assertTrue(hook.wiringComplete());
    }

    function testRegistersGraduationPoolWhileGraduating() external {
        vault.setHook(address(hook));
        curve.setGraduationState(1);
        PoolKey memory key = _poolKey();

        manager.beforeInitializeFrom(hook, POSITION_MANAGER, key);

        assertEq(hook.tokenForPool(key.toId()), TOKEN);
        assertEq(hook.quoteForPool(key.toId()), address(0));
    }

    function testRejectsWrongFeeWhileGraduating() external {
        vault.setHook(address(hook));
        curve.setGraduationState(1);
        PoolKey memory key = _poolKey();
        key.fee = 3000;

        vm.expectRevert(TopBlastHook.InvalidPool.selector);
        manager.beforeInitializeFrom(hook, POSITION_MANAGER, key);
    }

    function testRejectsWrongTickSpacingWhileGraduating() external {
        vault.setHook(address(hook));
        curve.setGraduationState(1);
        PoolKey memory key = _poolKey();
        key.tickSpacing = 10;

        vm.expectRevert(TopBlastHook.InvalidPool.selector);
        manager.beforeInitializeFrom(hook, POSITION_MANAGER, key);
    }

    function testRejectsOtherSenderWhileGraduating() external {
        vault.setHook(address(hook));
        curve.setGraduationState(1);

        vm.expectRevert(TopBlastHook.InvalidPool.selector);
        manager.beforeInitializeFrom(hook, address(0xBAD), _poolKey());
    }

    function testRejectsWhileGraduatingWhenAdapterUsesAnotherHook() external {
        vault.setHook(address(hook));
        curve.setGraduationState(1);
        adapter.setHook(address(0xDEAD));

        vm.expectRevert(TopBlastHook.InvalidPool.selector);
        manager.beforeInitializeFrom(hook, POSITION_MANAGER, _poolKey());
    }

    function testRejectsCurveBeforeGraduationStarts() external {
        vault.setHook(address(hook));
        curve.setGraduationState(0);

        vm.expectRevert(TopBlastHook.InvalidPool.selector);
        manager.beforeInitializeFrom(hook, POSITION_MANAGER, _poolKey());
    }

    function testCollectsProtocolAndCreatorFeesAfterWiring() external {
        vault.setHook(address(hook));
        PoolKey memory key = _poolKey();
        manager.beforeInitialize(hook, key);
        vm.deal(address(manager), 1 ether);

        manager.beforeSwap(
            hook,
            key,
            SwapParams({ zeroForOne: true, amountSpecified: -1 ether, sqrtPriceLimitX96: 1 })
        );

        assertEq(vault.treasuryBalance() + vault.buybackBalance(), 0.01 ether);
        assertEq(vault.creatorBalance(curve.feeRecipient()), 0.05 ether);
    }

    function _mineAndDeployHook() private returns (TopBlastHook deployed) {
        bytes memory constructorArgs =
            abi.encode(IPoolManager(address(manager)), address(factory), address(vault));
        (address predicted, bytes32 salt) = HookMiner.find(
            address(this), _permissionFlags(), type(TopBlastHook).creationCode, constructorArgs
        );
        deployed = new TopBlastHook{ salt: salt }(
            IPoolManager(address(manager)), address(factory), address(vault)
        );
        assertEq(address(deployed), predicted);
    }

    function _deployVault() private returns (TopBlastFeeVault deployed) {
        TopBlastFeeVault implementation = new TopBlastFeeVault();
        bytes memory data =
            abi.encodeCall(implementation.initialize, (address(this), address(0xA11CE)));
        deployed =
            TopBlastFeeVault(payable(address(new ERC1967Proxy(address(implementation), data))));
    }

    function _poolKey() private view returns (PoolKey memory) {
        return PoolKey({
            currency0: Currency.wrap(address(0)),
            currency1: Currency.wrap(TOKEN),
            fee: LP_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
    }

    function _permissionFlags() private pure returns (uint160) {
        return Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
            | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;
    }
}
