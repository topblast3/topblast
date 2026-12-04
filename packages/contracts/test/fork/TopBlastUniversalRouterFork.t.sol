// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IHooks } from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import { Currency } from "@uniswap/v4-core/src/types/Currency.sol";
import { PoolKey } from "@uniswap/v4-core/src/types/PoolKey.sol";
import { IV4Router } from "@uniswap/v4-periphery/src/interfaces/IV4Router.sol";
import { IV4Quoter } from "@uniswap/v4-periphery/src/interfaces/IV4Quoter.sol";
import { Actions } from "@uniswap/v4-periphery/src/libraries/Actions.sol";

interface IUniversalRouterFork {
    function execute(bytes calldata commands, bytes[] calldata inputs, uint256 deadline)
        external
        payable;
}

interface IPermit2Fork {
    function approve(address token, address spender, uint160 amount, uint48 expiration) external;
}

interface IFeeVaultFork {
    function creatorBalance(address creator) external view returns (uint256);
    function treasuryBalance() external view returns (uint256);
    function buybackBalance() external view returns (uint256);
}

interface IHookFork {
    function factory() external view returns (address);
    function feeVault() external view returns (address);
    function tokenForPool(bytes32 poolId) external view returns (address);
}

interface IFactoryFork {
    function curveForToken(address token) external view returns (address);
}

interface ICurveFork {
    function creatorFeeBps() external view returns (uint16);
    function feeRecipient() external view returns (address);
    function graduationState() external view returns (uint8);
}

/// @notice Fork test for post-graduation trading: buys and sells a graduated Topblast token
/// through the OFFICIAL Uniswap Universal Router (V4_SWAP), checks the official V4Quoter
/// quotes match the executed swaps and that the hook's fees land in the FeeVault.
/// A route may be marked executable (TOPBLAST_POST_GRADUATION_EXECUTABLE=true) only after
/// this test passes on that chain. Runs only with TOPBLAST_FORK_RPC_URL set; the pool
/// defaults to the graduated $EARTH pool on Robinhood testnet and can be overridden with
/// TOPBLAST_FORK_TOKEN / TOPBLAST_FORK_HOOK.
contract TopBlastUniversalRouterForkTest is Test {
    uint8 private constant V4_SWAP = 0x10;
    uint256 private constant PROTOCOL_FEE_BPS = 100;
    uint256 private constant BPS = 10_000;

    address private constant UNIVERSAL_ROUTER = 0x8876789976dEcBfCbBbe364623C63652db8C0904;
    address private constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address private constant V4_QUOTER = 0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94;
    address private constant POOL_MANAGER = 0x8366a39CC670B4001A1121B8F6A443A643e40951;

    address private constant EARTH = 0x35fa82B1D0adC9321dbc6801c65Dc804c60Bde2B;
    address private constant TESTNET_HOOK = 0x83634A610c43151159574d94b00D4b4FB965A0CC;

    address private trader = makeAddr("topblast-ur-trader");
    PoolKey private key;
    IERC20 private token;
    IFeeVaultFork private vault;
    ICurveFork private curve;

    function setUp() public {
        string memory rpc = vm.envOr("TOPBLAST_FORK_RPC_URL", string(""));
        if (bytes(rpc).length == 0) vm.skip(true);
        vm.createSelectFork(rpc);

        address tokenAddress = vm.envOr("TOPBLAST_FORK_TOKEN", EARTH);
        address hook = vm.envOr("TOPBLAST_FORK_HOOK", TESTNET_HOOK);
        token = IERC20(tokenAddress);
        key = PoolKey({
            currency0: Currency.wrap(address(0)),
            currency1: Currency.wrap(tokenAddress),
            fee: 0,
            tickSpacing: 60,
            hooks: IHooks(hook)
        });
        vault = IFeeVaultFork(IHookFork(hook).feeVault());
        curve = ICurveFork(IFactoryFork(IHookFork(hook).factory()).curveForToken(tokenAddress));

        assertGt(UNIVERSAL_ROUTER.code.length, 0, "universal router has no code");
        assertGt(PERMIT2.code.length, 0, "permit2 has no code");
        assertGt(V4_QUOTER.code.length, 0, "quoter has no code");
        assertGt(POOL_MANAGER.code.length, 0, "pool manager has no code");
        assertEq(address(IV4Quoter(V4_QUOTER).poolManager()), POOL_MANAGER);
        assertEq(curve.graduationState(), 2, "token not graduated");
        assertEq(
            IHookFork(hook).tokenForPool(keccak256(abi.encode(key))),
            tokenAddress,
            "pool not registered"
        );
        vm.deal(trader, 10 ether);
    }

    function testBuyThroughUniversalRouter() external {
        uint128 amountIn = 0.01 ether;
        (uint256 quoted,) = IV4Quoter(V4_QUOTER)
            .quoteExactInputSingle(
                IV4Quoter.QuoteExactSingleParams({
                    poolKey: key, zeroForOne: true, exactAmount: amountIn, hookData: ""
                })
            );
        assertGt(quoted, 0);

        FeeSnapshot memory beforeFees = _fees();
        uint256 ethBefore = trader.balance;
        uint256 tokenBefore = token.balanceOf(trader);

        vm.prank(trader);
        IUniversalRouterFork(UNIVERSAL_ROUTER).execute{ value: amountIn }(
            _swapCommand(), _swapInputs(true, amountIn, uint128(quoted)), block.timestamp + 60
        );

        assertEq(trader.balance, ethBefore - amountIn, "eth spent");
        assertEq(token.balanceOf(trader) - tokenBefore, quoted, "tokens received == quote");
        _assertFees(beforeFees, amountIn);
        emit log_named_uint("buy: eth in", amountIn);
        emit log_named_uint("buy: tokens out (== V4Quoter)", quoted);
    }

    function testSellThroughUniversalRouterWithPermit2() external {
        // Buy first so the trader has tokens to sell.
        vm.prank(trader);
        IUniversalRouterFork(UNIVERSAL_ROUTER).execute{ value: 0.01 ether }(
            _swapCommand(), _swapInputs(true, 0.01 ether, 0), block.timestamp + 60
        );
        uint128 amountIn = uint128(token.balanceOf(trader) / 2);
        assertGt(amountIn, 0);

        (uint256 quoted,) = IV4Quoter(V4_QUOTER)
            .quoteExactInputSingle(
                IV4Quoter.QuoteExactSingleParams({
                    poolKey: key, zeroForOne: false, exactAmount: amountIn, hookData: ""
                })
            );
        assertGt(quoted, 0);

        vm.startPrank(trader);
        token.approve(PERMIT2, type(uint256).max);
        IPermit2Fork(PERMIT2)
            .approve(address(token), UNIVERSAL_ROUTER, amountIn, uint48(block.timestamp + 600));
        vm.stopPrank();

        FeeSnapshot memory beforeFees = _fees();
        uint256 ethBefore = trader.balance;
        uint256 tokenBefore = token.balanceOf(trader);

        vm.prank(trader);
        IUniversalRouterFork(UNIVERSAL_ROUTER)
            .execute(
                _swapCommand(), _swapInputs(false, amountIn, uint128(quoted)), block.timestamp + 60
            );

        assertEq(tokenBefore - token.balanceOf(trader), amountIn, "tokens spent");
        uint256 ethOut = trader.balance - ethBefore;
        assertEq(ethOut, quoted, "eth received == quote");
        // Sell fee is charged on the gross ETH output: net = gross - fee.
        uint256 feeBps = PROTOCOL_FEE_BPS + curve.creatorFeeBps();
        uint256 gross = (ethOut * BPS) / (BPS - feeBps);
        _assertFeesApprox(beforeFees, gross);
        emit log_named_uint("sell: tokens in", amountIn);
        emit log_named_uint("sell: eth out (== V4Quoter)", ethOut);
    }

    function testSlippageGuardRevertsThroughUniversalRouter() external {
        uint128 amountIn = 0.01 ether;
        (uint256 quoted,) = IV4Quoter(V4_QUOTER)
            .quoteExactInputSingle(
                IV4Quoter.QuoteExactSingleParams({
                    poolKey: key, zeroForOne: true, exactAmount: amountIn, hookData: ""
                })
            );
        vm.prank(trader);
        vm.expectRevert();
        IUniversalRouterFork(UNIVERSAL_ROUTER).execute{ value: amountIn }(
            _swapCommand(), _swapInputs(true, amountIn, uint128(quoted + 1)), block.timestamp + 60
        );
    }

    struct FeeSnapshot {
        uint256 vaultBalance;
        uint256 creator;
        uint256 treasury;
        uint256 buyback;
    }

    function _fees() private view returns (FeeSnapshot memory snapshot) {
        snapshot.vaultBalance = address(vault).balance;
        snapshot.creator = vault.creatorBalance(curve.feeRecipient());
        snapshot.treasury = vault.treasuryBalance();
        snapshot.buyback = vault.buybackBalance();
    }

    function _assertFees(FeeSnapshot memory beforeFees, uint256 quoteAmount) private view {
        uint256 protocolFee = (quoteAmount * PROTOCOL_FEE_BPS) / BPS;
        uint256 creatorFee = (quoteAmount * curve.creatorFeeBps()) / BPS;
        FeeSnapshot memory afterFees = _fees();
        assertEq(afterFees.vaultBalance - beforeFees.vaultBalance, protocolFee + creatorFee);
        assertEq(afterFees.creator - beforeFees.creator, creatorFee, "creator fee");
        assertEq(
            (afterFees.treasury + afterFees.buyback) - (beforeFees.treasury + beforeFees.buyback),
            protocolFee,
            "protocol fee"
        );
    }

    function _assertFeesApprox(FeeSnapshot memory beforeFees, uint256 grossQuote) private view {
        uint256 expected = (grossQuote * (PROTOCOL_FEE_BPS + curve.creatorFeeBps())) / BPS;
        FeeSnapshot memory afterFees = _fees();
        uint256 collected = afterFees.vaultBalance - beforeFees.vaultBalance;
        assertGt(collected, 0, "no sell fee");
        assertApproxEqAbs(collected, expected, 2, "sell fee");
        assertGt(afterFees.creator, beforeFees.creator, "creator fee");
    }

    function _swapCommand() private pure returns (bytes memory) {
        return abi.encodePacked(V4_SWAP);
    }

    function _swapInputs(bool buy, uint128 amountIn, uint128 minOut)
        private
        view
        returns (bytes[] memory inputs)
    {
        bytes memory actions = abi.encodePacked(
            uint8(Actions.SWAP_EXACT_IN_SINGLE), uint8(Actions.SETTLE_ALL), uint8(Actions.TAKE_ALL)
        );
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
        Currency input = buy ? key.currency0 : key.currency1;
        Currency output = buy ? key.currency1 : key.currency0;
        params[1] = abi.encode(input, uint256(amountIn));
        params[2] = abi.encode(output, uint256(minOut));
        inputs = new bytes[](1);
        inputs[0] = abi.encode(actions, params);
    }
}
