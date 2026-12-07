// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IPoolManager } from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import { PoolSwapTest } from "@uniswap/v4-core/src/test/PoolSwapTest.sol";
import { Currency } from "@uniswap/v4-core/src/types/Currency.sol";
import { PoolKey } from "@uniswap/v4-core/src/types/PoolKey.sol";
import { PositionManager } from "@uniswap/v4-periphery/src/PositionManager.sol";
import { IV4Router } from "@uniswap/v4-periphery/src/interfaces/IV4Router.sol";
import { IV4Quoter } from "@uniswap/v4-periphery/src/interfaces/IV4Quoter.sol";
import { Actions } from "@uniswap/v4-periphery/src/libraries/Actions.sol";

import { TopBlastCurve } from "../../src/TopBlastCurve.sol";
import { TopBlastGraduationIntegrationTest } from "../TopBlastGraduationIntegration.t.sol";

interface IMainnetUniversalRouter {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline)
        external
        payable;
}

interface IMainnetPermit2 {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

/// @notice Robinhood MAINNET fork: Topblast is not deployed on mainnet yet, so this deploys the
/// Topblast stack on the fork against the OFFICIAL mainnet PoolManager, PositionManager and
/// Permit2, graduates a token into a real v4 pool and trades it through the OFFICIAL Universal
/// Router, priced by the OFFICIAL V4Quoter. It also reruns the graduation integration tests on
/// the official mainnet v4 deployment. Runs only with TOPBLAST_MAINNET_FORK_RPC_URL set.
/// Set TOPBLAST_POST_GRADUATION_EXECUTABLE on mainnet only after this passes AND
/// TopBlastUniversalRouterFork.t.sol passes against the real mainnet deployment.
contract TopBlastMainnetUniversalRouterForkTest is TopBlastGraduationIntegrationTest {
    uint8 private constant V4_SWAP = 0x10;
    uint256 private constant ROBINHOOD_MAINNET_CHAIN_ID = 4663;
    uint256 private constant ELYSIUM_MAINNET_CHAIN_ID = 99_901;

    address private v4PoolManager;
    address private v4PositionManager;
    address private v4Permit2;
    address private v4UniversalRouter;
    address private v4Quoter;

    function setUp() public override {
        string memory rpc = vm.envOr("TOPBLAST_MAINNET_FORK_RPC_URL", string(""));
        if (bytes(rpc).length == 0) vm.skip(true);
        vm.createSelectFork(rpc);
        if (block.chainid == ROBINHOOD_MAINNET_CHAIN_ID) {
            v4PoolManager = 0x8366a39CC670B4001A1121B8F6A443A643e40951;
            v4PositionManager = 0x58daec3116aae6D93017bAAea7749052E8a04fA7;
            v4Permit2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
            v4UniversalRouter = 0x8876789976dEcBfCbBbe364623C63652db8C0904;
            v4Quoter = 0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94;
        } else {
            assertEq(block.chainid, ELYSIUM_MAINNET_CHAIN_ID, "unsupported mainnet fork chain");
            v4PoolManager = 0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1;
            v4PositionManager = 0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518;
            v4Permit2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
            v4UniversalRouter = 0x1B341FDD55d56F8E08409A2C25DDFad93Eb03C1a;
            v4Quoter = 0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5;
        }
        for (uint256 index; index < 5; index++) {
            address target =
                [v4PoolManager, v4PositionManager, v4Permit2, v4UniversalRouter, v4Quoter][index];
            assertGt(target.code.length, 0, "official v4 contract has no code");
        }

        poolManager = IPoolManager(v4PoolManager);
        positionManager = PositionManager(payable(v4PositionManager));
        v4Router = new PoolSwapTest(poolManager);
        _deployTopblast(v4Permit2);
    }

    function testGraduatedPoolTradesThroughOfficialUniversalRouter() external {
        (address token, TopBlastCurve curve) = _launch();
        vm.warp(block.timestamp + 301);
        _buy(token, address(0xB0B1), 0.2 ether);
        _buy(token, address(0xB0B2), 0.2 ether);
        _buy(token, address(0xB0B3), 1 ether);
        vm.prank(KEEPER);
        curve.graduate();
        assertEq(curve.graduationState(), 2);

        PoolKey memory key = _poolKey(token);
        assertEq(Currency.unwrap(key.currency0), address(0));
        vm.deal(TRADER, 1 ether);

        // Buy: native in, fee taken by the hook from the input.
        uint128 buyIn = 0.05 ether;
        uint256 quotedBuy = _quote(key, true, buyIn);
        uint256 creatorBefore = vault.creatorBalance(CREATOR);
        uint256 protocolBefore = vault.treasuryBalance() + vault.buybackBalance();
        vm.prank(TRADER);
        IMainnetUniversalRouter(v4UniversalRouter).execute{ value: buyIn }(
            abi.encodePacked(V4_SWAP),
            _inputs(key, true, buyIn, uint128(quotedBuy)),
            block.timestamp
        );
        assertEq(IERC20(token).balanceOf(TRADER), quotedBuy, "buy == V4Quoter");
        assertEq(vault.creatorBalance(CREATOR) - creatorBefore, 0.0025 ether);
        assertEq(vault.treasuryBalance() + vault.buybackBalance() - protocolBefore, 0.0005 ether);

        // Sell: token in through Permit2, fee taken by the hook from the native output.
        uint128 sellIn = uint128(quotedBuy / 2);
        uint256 quotedSell = _quote(key, false, sellIn);
        vm.startPrank(TRADER);
        IERC20(token).approve(v4Permit2, type(uint256).max);
        IMainnetPermit2(v4Permit2)
            .approve(token, v4UniversalRouter, sellIn, uint48(block.timestamp + 600));
        uint256 ethBefore = TRADER.balance;
        IMainnetUniversalRouter(v4UniversalRouter)
            .execute(
                abi.encodePacked(V4_SWAP),
                _inputs(key, false, sellIn, uint128(quotedSell)),
                block.timestamp
            );
        vm.stopPrank();
        assertEq(TRADER.balance - ethBefore, quotedSell, "sell == V4Quoter");
        assertGt(vault.creatorBalance(CREATOR), creatorBefore + 0.0025 ether, "sell creator fee");
        emit log_named_uint("mainnet fork buy tokens out", quotedBuy);
        emit log_named_uint("mainnet fork sell eth out", quotedSell);
    }

    function _quote(PoolKey memory key, bool zeroForOne, uint128 amountIn)
        private
        returns (uint256 amountOut)
    {
        (amountOut,) = IV4Quoter(v4Quoter)
            .quoteExactInputSingle(
                IV4Quoter.QuoteExactSingleParams({
                    poolKey: key, zeroForOne: zeroForOne, exactAmount: amountIn, hookData: ""
                })
            );
        assertGt(amountOut, 0);
    }

    function _inputs(PoolKey memory key, bool buy, uint128 amountIn, uint128 minOut)
        private
        pure
        returns (bytes[] memory inputs)
    {
        bytes[] memory params = new bytes[](3);
        params[0] = abi.encode(
            IV4Router.ExactInputSingleParams({
                poolKey: key,
                zeroForOne: buy,
                amountIn: amountIn,
                amountOutMinimum: minOut,
                hookData: ""
            })
        );
        params[1] = abi.encode(buy ? key.currency0 : key.currency1, uint256(amountIn));
        params[2] = abi.encode(buy ? key.currency1 : key.currency0, uint256(minOut));
        inputs = new bytes[](1);
        inputs[0] = abi.encode(
            abi.encodePacked(
                uint8(Actions.SWAP_EXACT_IN_SINGLE),
                uint8(Actions.SETTLE_ALL),
                uint8(Actions.TAKE_ALL)
            ),
            params
        );
    }
}
