// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { ERC1967Proxy } from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import { TopBlastCurve } from "../src/TopBlastCurve.sol";
import { TopBlastFeeVault } from "../src/TopBlastFeeVault.sol";
import { TopBlastToken } from "../src/TopBlastToken.sol";
import {
    FeeDestination,
    FeeDestinationType,
    LaunchConfig,
    ProtectionConfig
} from "../src/libraries/TopBlastTypes.sol";

contract MockTopBlastGraduationAdapter {
    using SafeERC20 for IERC20;

    address public constant POOL = address(0x4444);
    uint256 public calls;

    function graduate(address token, address, uint256 quoteAmount, uint256 tokenAmount)
        external
        payable
        returns (address, uint256, uint256)
    {
        require(msg.value == quoteAmount, "quote");
        IERC20(token).safeTransferFrom(msg.sender, address(this), tokenAmount);
        calls += 1;
        return (POOL, quoteAmount, tokenAmount);
    }
}

/// @dev Probes what the curve exposes while the adapter is running inside graduate().
contract ProbingGraduationAdapter {
    using SafeERC20 for IERC20;

    address public constant POOL = address(0x5555);
    uint8 public stateDuringCall;
    uint256 public raisedDuringCall;
    bool public reentryBlocked;
    bool public buyBlocked;
    bool public sellBlocked;
    bool public failNext;

    function setFailNext(bool fail) external {
        failNext = fail;
    }

    function graduate(address token, address, uint256 quoteAmount, uint256 tokenAmount)
        external
        payable
        returns (address, uint256, uint256)
    {
        TopBlastCurve curve = TopBlastCurve(payable(msg.sender));
        stateDuringCall = curve.graduationState();
        raisedDuringCall = curve.nativeRaised();
        (bool ok,) = msg.sender.call(abi.encodeCall(TopBlastCurve.graduate, ()));
        reentryBlocked = !ok;
        (ok,) = msg.sender.call{ value: 1 }(
            abi.encodeCall(TopBlastCurve.buy, (0, block.timestamp + 1))
        );
        buyBlocked = !ok;
        (ok,) = msg.sender.call(abi.encodeCall(TopBlastCurve.sell, (1, 0, block.timestamp + 1)));
        sellBlocked = !ok;
        require(!failNext, "adapter failed");
        IERC20(token).safeTransferFrom(msg.sender, address(this), tokenAmount);
        return (POOL, quoteAmount, tokenAmount);
    }
}

contract TopBlastCurveGraduationTest is Test {
    address private constant CREATOR = address(0xC0FFEE);
    address private constant BUYER = address(0xB0B);

    address public graduationAdapter;
    TopBlastCurve private curve;
    TopBlastToken private token;
    MockTopBlastGraduationAdapter private adapter;

    function setUp() external {
        adapter = new MockTopBlastGraduationAdapter();
        graduationAdapter = address(adapter);

        TopBlastFeeVault vault = _deployVault();
        curve = _deployCurve(address(vault));
        token = new TopBlastToken(
            "Topblast Test",
            "TBLAST",
            "ipfs://test",
            bytes32(uint256(1)),
            bytes32(uint256(2)),
            address(curve)
        );
        curve.initializeToken(address(token));
        vault.setDepositor(address(curve), true);

        vm.deal(BUYER, 2 ether);
        vm.roll(block.number + 1);
    }

    function testGraduationIsPermissionlessAndIdempotent() external {
        vm.prank(BUYER);
        curve.buy{ value: 1 ether }(1, block.timestamp + 1 minutes);
        assertTrue(curve.thresholdReached());
        uint256 graduatingTokens = token.balanceOf(address(curve));

        vm.prank(address(0x1234));
        curve.graduate();

        assertEq(curve.graduationState(), 2);
        assertEq(curve.graduationPool(), adapter.POOL());
        assertEq(curve.nativeRaised(), 0);
        assertEq(token.balanceOf(address(adapter)), graduatingTokens);
        assertEq(adapter.calls(), 1);

        curve.graduate();
        assertEq(adapter.calls(), 1);
    }

    function testCurveIsGraduatedAndLockedWhileAdapterRuns() external {
        ProbingGraduationAdapter probe = new ProbingGraduationAdapter();
        graduationAdapter = address(probe);
        vm.deal(address(probe), 1);
        vm.prank(BUYER);
        curve.buy{ value: 1 ether }(1, block.timestamp + 1 minutes);

        curve.graduate();

        assertEq(probe.stateDuringCall(), 2);
        assertEq(probe.raisedDuringCall(), 0);
        assertTrue(probe.reentryBlocked());
        assertTrue(probe.buyBlocked());
        assertTrue(probe.sellBlocked());
        assertEq(curve.graduationState(), 2);
        assertEq(curve.graduationPool(), probe.POOL());
    }

    function testAdapterFailureRevertsGraduationAtomically() external {
        ProbingGraduationAdapter probe = new ProbingGraduationAdapter();
        probe.setFailNext(true);
        graduationAdapter = address(probe);
        vm.deal(address(probe), 1);
        vm.prank(BUYER);
        curve.buy{ value: 1 ether }(1, block.timestamp + 1 minutes);
        uint256 raised = curve.nativeRaised();
        uint256 tokens = token.balanceOf(address(curve));

        vm.expectRevert(bytes("adapter failed"));
        curve.graduate();

        assertEq(curve.graduationState(), 0);
        assertEq(curve.nativeRaised(), raised);
        assertEq(token.balanceOf(address(curve)), tokens);
        assertEq(address(curve).balance, raised);
        assertEq(curve.graduationPool(), address(0));
    }

    function testCannotGraduateBeforeThreshold() external {
        vm.expectRevert(TopBlastCurve.ThresholdNotReached.selector);
        curve.graduate();
    }

    function _deployVault() private returns (TopBlastFeeVault deployed) {
        TopBlastFeeVault implementation = new TopBlastFeeVault();
        bytes memory data =
            abi.encodeCall(implementation.initialize, (address(this), address(0xA11CE)));
        deployed =
            TopBlastFeeVault(payable(address(new ERC1967Proxy(address(implementation), data))));
    }

    function _deployCurve(address vault) private returns (TopBlastCurve deployed) {
        TopBlastCurve implementation = new TopBlastCurve();
        bytes memory data = abi.encodeCall(
            implementation.initialize,
            (
                address(this),
                CREATOR,
                address(0),
                CREATOR,
                vault,
                0,
                _config(),
                FeeDestination({ kind: FeeDestinationType.Wallet, buybackBps: 0 }),
                ProtectionConfig({
                    policyId: bytes32(0),
                    windowSeconds: 0,
                    maxBuyBpsPerTransaction: 0,
                    maxBuyBpsPerAddress: 0
                })
            )
        );
        deployed = TopBlastCurve(payable(address(new ERC1967Proxy(address(implementation), data))));
    }

    function _config() private pure returns (LaunchConfig memory) {
        return LaunchConfig({
            graduationThresholdNative: 0.62 ether,
            virtualNativeReserve: 0.248 ether,
            virtualTokenReserve: 1_000_000_000 ether,
            sniperTaxStartBps: 0,
            sniperTaxDecaySeconds: 0,
            maxWalletBps: 0,
            maxWalletWindowSeconds: 0,
            launchFeeNative: 0
        });
    }
}
