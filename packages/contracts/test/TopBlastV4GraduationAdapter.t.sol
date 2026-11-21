// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { PoolKey } from "@uniswap/v4-core/src/types/PoolKey.sol";
import { Currency } from "@uniswap/v4-core/src/types/Currency.sol";
import { Actions } from "@uniswap/v4-periphery/src/libraries/Actions.sol";

import { TopBlastToken } from "../src/TopBlastToken.sol";
import { TopBlastV4GraduationAdapter } from "../src/TopBlastV4GraduationAdapter.sol";

contract MockAdapterFactory {
    mapping(address token => address curve) public curveForToken;

    function register(address token, address curve) external {
        curveForToken[token] = curve;
    }
}

contract MockAdapterPermit2 {
    using SafeERC20 for IERC20;

    function approve(address, address, uint160, uint48) external { }

    function transferFrom(address from, address to, uint160 amount, address token) external {
        IERC20(token).safeTransferFrom(from, to, amount);
    }
}

contract MockAdapterPositionManager {
    using SafeERC20 for IERC20;

    address private constant POOL_SINK = address(0xB001);

    MockAdapterPermit2 public immutable permit2;
    uint256 public nextTokenId = 1;
    mapping(uint256 tokenId => address owner) public ownerOf;

    constructor(MockAdapterPermit2 permit2_) {
        permit2 = permit2_;
    }

    function initializePool(PoolKey calldata, uint160) external pure returns (int24) {
        return 0;
    }

    function modifyLiquidities(bytes calldata unlockData, uint256) external payable {
        (bytes memory actions, bytes[] memory params) = abi.decode(unlockData, (bytes, bytes[]));
        require(actions.length == 5, "actions length");
        require(uint8(actions[3]) == Actions.SWEEP, "token sweep");
        require(uint8(actions[4]) == Actions.SWEEP, "native sweep");
        (PoolKey memory key,,,, uint128 amount0, uint128 amount1,,) = abi.decode(
            params[0], (PoolKey, int24, int24, uint128, uint128, uint128, address, bytes)
        );
        (address token, uint128 tokenAmount) = Currency.unwrap(key.currency0) == address(0)
            ? (Currency.unwrap(key.currency1), amount1)
            : (Currency.unwrap(key.currency0), amount0);
        permit2.transferFrom(msg.sender, POOL_SINK, uint160(tokenAmount), token);

        ownerOf[nextTokenId] = msg.sender;
        nextTokenId += 1;

        uint256 refund = msg.value / 10;
        payable(POOL_SINK).transfer(msg.value - refund);
        payable(msg.sender).transfer(refund);

        uint256 tokenDust = IERC20(token).balanceOf(address(this));
        if (tokenDust > 0) IERC20(token).safeTransfer(msg.sender, tokenDust);
        uint256 nativeDust = address(this).balance;
        if (nativeDust > 0) payable(msg.sender).transfer(nativeDust);
    }

    function transferFrom(address from, address to, uint256 tokenId) external {
        require(ownerOf[tokenId] == from && msg.sender == from, "owner");
        ownerOf[tokenId] = to;
    }
}

contract MockAdapterHook { }

contract MockGraduatingCurve {
    using SafeERC20 for IERC20;

    address public immutable quote;

    constructor(address quote_) {
        quote = quote_;
    }

    function graduate(
        TopBlastV4GraduationAdapter adapter,
        address token,
        uint256 quoteAmount,
        uint256 tokenAmount
    ) external returns (address pool, uint256 quoteUsed, uint256 tokenUsed) {
        IERC20(token).forceApprove(address(adapter), tokenAmount);
        return adapter.graduate{ value: quoteAmount }(token, quote, quoteAmount, tokenAmount);
    }

    receive() external payable { }
}

contract TopBlastV4GraduationAdapterTest is Test {
    address private constant TREASURY = address(0xA11CE);
    address private constant DEAD = 0x000000000000000000000000000000000000dEaD;

    MockAdapterFactory private factory;
    MockAdapterPositionManager private positionManager;
    MockGraduatingCurve private curve;
    TopBlastV4GraduationAdapter private adapter;
    TopBlastToken private token;

    function setUp() external {
        factory = new MockAdapterFactory();
        MockAdapterPermit2 permit2 = new MockAdapterPermit2();
        positionManager = new MockAdapterPositionManager(permit2);
        curve = new MockGraduatingCurve(address(0));
        MockAdapterHook hook = new MockAdapterHook();
        adapter = new TopBlastV4GraduationAdapter(
            address(factory),
            address(positionManager),
            address(permit2),
            address(hook),
            payable(TREASURY),
            0,
            60
        );
        token = new TopBlastToken(
            "Topblast Test",
            "TBLAST",
            "ipfs://test",
            bytes32(uint256(1)),
            bytes32(uint256(2)),
            address(curve)
        );
        factory.register(address(token), address(curve));
        vm.deal(address(curve), 1 ether);
    }

    function testBurnsPositionAndResidualTokensAndSweepsNative() external {
        vm.deal(address(positionManager), 0.05 ether);
        vm.prank(address(curve));
        token.transfer(address(positionManager), 10 ether);
        uint256 tokenAmount = token.balanceOf(address(curve));
        payable(address(adapter)).transfer(0.2 ether);

        curve.graduate(adapter, address(token), 1 ether, tokenAmount);

        assertEq(positionManager.ownerOf(1), DEAD);
        assertGt(token.balanceOf(DEAD), 0);
        assertEq(token.balanceOf(address(0xB001)) + token.balanceOf(DEAD), 1_000_000_000 ether);
        assertEq(address(adapter).balance, 0);
        assertEq(token.balanceOf(address(adapter)), 0);
        assertEq(address(positionManager).balance, 0);
        assertEq(token.balanceOf(address(positionManager)), 0);
        assertEq(TREASURY.balance, 0.35 ether);
    }

    function testRejectsUnregisteredCurve() external {
        factory.register(address(token), address(0xBAD));
        uint256 tokenAmount = token.balanceOf(address(curve));

        vm.expectRevert(TopBlastV4GraduationAdapter.Unauthorized.selector);
        curve.graduate(adapter, address(token), 1 ether, tokenAmount);
    }

    function testLiquidityUsesFiveSeventhsOfRemainder() external view {
        assertEq(adapter.liquidityTokenAmount(700 ether), 500 ether);
    }
}
