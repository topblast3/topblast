// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { ERC1967Proxy } from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import { UpgradeableBeacon } from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IERC721 } from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import { PoolManager } from "@uniswap/v4-core/src/PoolManager.sol";
import { IPoolManager } from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import { IHooks } from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import { Hooks } from "@uniswap/v4-core/src/libraries/Hooks.sol";
import { StateLibrary } from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import { TickMath } from "@uniswap/v4-core/src/libraries/TickMath.sol";
import { PoolSwapTest } from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import { Currency } from "@uniswap/v4-core/src/types/Currency.sol";
import { PoolId, PoolIdLibrary } from "@uniswap/v4-core/src/types/PoolId.sol";
import { PoolKey } from "@uniswap/v4-core/src/types/PoolKey.sol";
import { SwapParams } from "@uniswap/v4-core/src/types/PoolOperation.sol";
import { PositionManager } from "@uniswap/v4-periphery/src/PositionManager.sol";
import { IPositionDescriptor } from "@uniswap/v4-periphery/src/interfaces/IPositionDescriptor.sol";
import { IWETH9 } from "@uniswap/v4-periphery/src/interfaces/external/IWETH9.sol";
import { HookMiner } from "@uniswap/v4-periphery/src/utils/HookMiner.sol";
import { IAllowanceTransfer } from "permit2/src/interfaces/IAllowanceTransfer.sol";
import { DeployPermit2 } from "permit2/test/utils/DeployPermit2.sol";

import { TopBlastChainConfig } from "../src/TopBlastChainConfig.sol";
import { TopBlastCurve } from "../src/TopBlastCurve.sol";
import { TopBlastCurveDeployer } from "../src/TopBlastCurveDeployer.sol";
import { TopBlastFeeVault } from "../src/TopBlastFeeVault.sol";
import { TopBlastHook } from "../src/TopBlastHook.sol";
import { TopBlastLaunchFactory } from "../src/TopBlastLaunchFactory.sol";
import { TopBlastProtectionPolicyRegistry } from "../src/TopBlastProtectionPolicyRegistry.sol";
import { TopBlastQuoteRegistry } from "../src/TopBlastQuoteRegistry.sol";
import { TopBlastSwapRouter } from "../src/TopBlastSwapRouter.sol";
import { TopBlastTokenDeployer } from "../src/TopBlastTokenDeployer.sol";
import { TopBlastV4GraduationAdapter } from "../src/TopBlastV4GraduationAdapter.sol";
import {
    FeeDestination,
    FeeDestinationType,
    LaunchConfig,
    LaunchParams
} from "../src/libraries/TopBlastTypes.sol";

/// @notice End-to-end graduation against the real Uniswap v4 PoolManager, PositionManager and
/// Permit2, wired the way the deploy script wires production. This is the path that deadlocked
/// when the hook only admitted pools of curves already in graduation state 2.
contract TopBlastGraduationIntegrationTest is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    address internal constant CREATOR = address(0xC0FFEE);
    address internal constant TREASURY = address(0xA11CE);
    address internal constant BUYBACK_OPERATOR = address(0xB1B1);
    address internal constant KEEPER = address(0x4EE9E4);
    address internal constant TRADER = address(0x7EADE4);
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;
    bytes32 internal constant POLICY_ID = keccak256("TOPBLAST_INTEGRATION_PROTECTION_V1");
    uint24 internal constant LP_FEE = 0;
    int24 internal constant TICK_SPACING = 60;
    uint256 internal constant THRESHOLD = 0.62 ether;
    uint256 internal constant VIRTUAL_NATIVE = 0.248 ether;

    IPoolManager internal poolManager;
    PositionManager internal positionManager;
    PoolSwapTest internal v4Router;
    TopBlastFeeVault internal vault;
    TopBlastLaunchFactory internal factory;
    TopBlastHook internal hook;
    TopBlastV4GraduationAdapter internal adapter;
    TopBlastSwapRouter internal curveRouter;

    receive() external payable { }

    function setUp() public virtual {
        poolManager = IPoolManager(address(new PoolManager(address(this))));
        // Canonical Permit2 bytecode etched at its canonical address (it pins solc 0.8.17).
        address permit2 = new DeployPermit2().deployPermit2();
        positionManager = new PositionManager(
            poolManager,
            IAllowanceTransfer(permit2),
            300_000,
            IPositionDescriptor(address(0)),
            IWETH9(address(0))
        );
        v4Router = new PoolSwapTest(poolManager);

        _deployTopblast(permit2);
    }

    function testCurveGraduatesIntoLiveV4PoolAndTradesThroughHook() external {
        (address token, TopBlastCurve curve) = _launch();

        // Fill the curve past the protection window, as real buyers would.
        vm.warp(block.timestamp + 301);
        _buy(token, address(0xB0B1), 0.2 ether);
        _buy(token, address(0xB0B2), 0.2 ether);
        _buy(token, address(0xB0B3), 1 ether); // capped at the threshold, rest refunded
        assertTrue(curve.thresholdReached());
        assertEq(curve.nativeRaised(), THRESHOLD);

        uint256 lpPositionId = positionManager.nextTokenId();

        // Anyone (the keeper) can graduate: no deadlock between curve state and hook.
        vm.prank(KEEPER);
        curve.graduate();

        assertEq(curve.graduationState(), 2);
        assertEq(curve.nativeRaised(), 0);
        assertEq(address(curve).balance, 0);
        assertEq(IERC20(token).balanceOf(address(curve)), 0);

        PoolKey memory key = _poolKey(token);
        PoolId poolId = key.toId();
        assertEq(curve.graduationPool(), address(uint160(uint256(PoolId.unwrap(poolId)))));
        assertEq(hook.tokenForPool(poolId), token);
        assertEq(hook.quoteForPool(poolId), address(0));

        (uint160 sqrtPriceX96,,,) = poolManager.getSlot0(poolId);
        assertGt(sqrtPriceX96, 0, "pool not initialized");
        assertGt(poolManager.getLiquidity(poolId), 0, "pool has no liquidity");

        assertEq(IERC721(address(positionManager)).ownerOf(lpPositionId), DEAD, "LP not burned");
        assertGt(IERC20(token).balanceOf(DEAD), 0, "residual tokens not burned");
        assertEq(address(adapter).balance, 0);
        assertEq(IERC20(token).balanceOf(address(adapter)), 0);

        // The curve router stays fail-closed; trading moves to the v4 pool.
        vm.expectRevert(TopBlastSwapRouter.PostGraduationRouteUnavailable.selector);
        curveRouter.buy{ value: 0.01 ether }(token, TRADER, 1, block.timestamp + 60);

        _swapThroughPool(token, key);

        // Graduation is idempotent: a second keeper call is a no-op.
        vm.prank(KEEPER);
        curve.graduate();
        assertEq(curve.graduationState(), 2);
    }

    function testNobodyCanCreateThePoolBeforeGraduation() external {
        (address token, TopBlastCurve curve) = _launch();

        // Before graduation, nobody can front-run the pool through the hook.
        PoolKey memory key = _poolKey(token);
        vm.expectRevert();
        poolManager.initialize(key, TickMath.getSqrtPriceAtTick(0));
        assertEq(curve.graduationState(), 0);
    }

    function _swapThroughPool(address token, PoolKey memory key) private {
        uint256 creatorFeesBefore = vault.creatorBalance(CREATOR);
        uint256 protocolBefore = vault.treasuryBalance() + vault.buybackBalance();

        vm.deal(TRADER, 1 ether);
        bool ethIsCurrency0 = Currency.unwrap(key.currency0) == address(0);
        vm.prank(TRADER);
        v4Router.swap{ value: 0.05 ether }(
            key,
            SwapParams({
                zeroForOne: ethIsCurrency0,
                amountSpecified: -0.05 ether,
                sqrtPriceLimitX96: ethIsCurrency0
                    ? TickMath.MIN_SQRT_PRICE + 1
                    : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings({ takeClaims: false, settleUsingBurn: false }),
            bytes("")
        );
        uint256 bought = IERC20(token).balanceOf(TRADER);
        assertGt(bought, 0, "post-graduation buy returned no tokens");
        assertEq(vault.creatorBalance(CREATOR) - creatorFeesBefore, 0.0025 ether);
        assertEq(vault.treasuryBalance() + vault.buybackBalance() - protocolBefore, 0.0005 ether);

        // And back out: sell half the tokens for ETH.
        uint256 ethBefore = TRADER.balance;
        vm.startPrank(TRADER);
        IERC20(token).approve(address(v4Router), bought);
        v4Router.swap(
            key,
            SwapParams({
                zeroForOne: !ethIsCurrency0,
                amountSpecified: -int256(bought / 2),
                sqrtPriceLimitX96: ethIsCurrency0
                    ? TickMath.MAX_SQRT_PRICE - 1
                    : TickMath.MIN_SQRT_PRICE + 1
            }),
            PoolSwapTest.TestSettings({ takeClaims: false, settleUsingBurn: false }),
            bytes("")
        );
        vm.stopPrank();
        assertGt(TRADER.balance, ethBefore, "post-graduation sell returned no ETH");
        assertGt(vault.creatorBalance(CREATOR), creatorFeesBefore + 0.0025 ether);
    }

    function _launch() internal returns (address token, TopBlastCurve curve) {
        vm.deal(CREATOR, 1 ether);
        vm.prank(CREATOR);
        address curveAddress;
        (token, curveAddress) = factory.launch(
            LaunchParams({
                name: "Topblast Integration",
                symbol: "TBINT",
                metadataURI: "ipfs://topblast-integration",
                quote: address(0),
                feeRecipient: CREATOR,
                creatorFeeBps: 500,
                feeDestination: FeeDestination({ kind: FeeDestinationType.Wallet, buybackBps: 0 }),
                openingBuyNative: 0,
                openingBuyMinTokens: 0
            }),
            bytes32(uint256(7)),
            keccak256("integration")
        );
        curve = TopBlastCurve(payable(curveAddress));
        vm.roll(block.number + 1);
    }

    function _buy(address token, address buyer, uint256 amount) internal {
        vm.deal(buyer, amount);
        vm.prank(buyer);
        curveRouter.buy{ value: amount }(token, buyer, 1, block.timestamp + 60);
    }

    function _poolKey(address token) internal view returns (PoolKey memory) {
        (address currency0, address currency1) =
            token < address(0) ? (token, address(0)) : (address(0), token);
        return PoolKey({
            currency0: Currency.wrap(currency0),
            currency1: Currency.wrap(currency1),
            fee: LP_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(hook))
        });
    }

    /// @dev Mirrors script/DeployTopblastTestnet.s.sol, with the mainnet curve calibration.
    function _deployTopblast(address permit2) internal {
        TopBlastChainConfig chainConfig =
            new TopBlastChainConfig(address(this), TREASURY, _launchConfig());
        TopBlastQuoteRegistry quotes = new TopBlastQuoteRegistry(address(this));
        TopBlastProtectionPolicyRegistry protections =
            new TopBlastProtectionPolicyRegistry(address(this));

        TopBlastFeeVault vaultImplementation = new TopBlastFeeVault();
        vault = TopBlastFeeVault(
            payable(address(
                    new ERC1967Proxy(
                        address(vaultImplementation),
                        abi.encodeCall(TopBlastFeeVault.initialize, (address(this), TREASURY))
                    )
                ))
        );

        UpgradeableBeacon beacon =
            new UpgradeableBeacon(address(new TopBlastCurve()), address(this));
        TopBlastTokenDeployer tokenDeployer = new TopBlastTokenDeployer(address(this));
        TopBlastCurveDeployer curveDeployer =
            new TopBlastCurveDeployer(address(this), address(beacon));

        TopBlastLaunchFactory factoryImplementation = new TopBlastLaunchFactory();
        factory = TopBlastLaunchFactory(
            payable(address(
                    new ERC1967Proxy(
                        address(factoryImplementation),
                        abi.encodeCall(
                            TopBlastLaunchFactory.initialize,
                            (
                                address(this),
                                address(chainConfig),
                                address(quotes),
                                address(protections),
                                address(vault),
                                address(tokenDeployer),
                                address(curveDeployer)
                            )
                        )
                    )
                ))
        );

        hook = _deployHook();
        adapter = new TopBlastV4GraduationAdapter(
            address(factory),
            address(positionManager),
            permit2,
            address(hook),
            payable(TREASURY),
            LP_FEE,
            TICK_SPACING
        );
        curveRouter = new TopBlastSwapRouter(address(factory));

        tokenDeployer.bindFactory(address(factory));
        curveDeployer.bindFactory(address(factory));
        vault.setFactory(address(factory));
        vault.setHook(address(hook));
        vault.setBuybackOperator(BUYBACK_OPERATOR, 0.01 ether);
        factory.setGraduationAdapter(address(adapter));
        factory.setSwapRouter(address(curveRouter));
        quotes.setQuote(address(0), true);
        protections.setPolicy(
            POLICY_ID,
            TopBlastProtectionPolicyRegistry.PolicyRecord({
                windowSeconds: 300,
                initialTaxBps: 2000,
                maxBuyBpsPerTransaction: 100,
                maxBuyBpsPerAddress: 200,
                enabled: true
            })
        );
        protections.setActivePolicy(POLICY_ID);
        factory.activate();
        assertEq(factory.wiringStatus(), factory.REQUIRED_WIRING());
    }

    function _deployHook() private returns (TopBlastHook deployed) {
        uint160 flags = Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG
            | Hooks.AFTER_SWAP_FLAG | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG
            | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;
        bytes memory args = abi.encode(poolManager, address(factory), address(vault));
        (address predicted, bytes32 salt) =
            HookMiner.find(address(this), flags, type(TopBlastHook).creationCode, args);
        deployed = new TopBlastHook{ salt: salt }(poolManager, address(factory), address(vault));
        assertEq(address(deployed), predicted);
    }

    function _launchConfig() private pure returns (LaunchConfig memory) {
        return LaunchConfig({
            graduationThresholdNative: THRESHOLD,
            virtualNativeReserve: VIRTUAL_NATIVE,
            virtualTokenReserve: 1_000_000_000 ether,
            sniperTaxStartBps: 2000,
            sniperTaxDecaySeconds: 300,
            maxWalletBps: 200,
            maxWalletWindowSeconds: 300,
            launchFeeNative: 0
        });
    }
}
