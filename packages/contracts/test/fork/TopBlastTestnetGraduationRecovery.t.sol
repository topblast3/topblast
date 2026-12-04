// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { UpgradeableBeacon } from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import { TopBlastCurve } from "../../src/TopBlastCurve.sol";

/// @notice Fork check against Robinhood testnet: upgrading the curve beacon unblocks a curve
/// stuck at the threshold with the live (old) hook and adapter. Runs only with
/// TOPBLAST_FORK_RPC_URL set.
contract TopBlastTestnetGraduationRecoveryTest is Test {
    TopBlastCurve private constant STUCK_CURVE =
        TopBlastCurve(payable(0x421dD787Db10198eED9f4684763fD873f4FF2615));
    UpgradeableBeacon private constant CURVE_BEACON =
        UpgradeableBeacon(0x8b53D23692fDE3fe416A4571Bd99C0d9964DfBd3);

    function testStuckCurveGraduatesAfterBeaconUpgrade() external {
        string memory rpc = vm.envOr("TOPBLAST_FORK_RPC_URL", string(""));
        if (bytes(rpc).length == 0) vm.skip(true);
        vm.createSelectFork(rpc);
        assertEq(block.chainid, 46_630);
        assertTrue(STUCK_CURVE.thresholdReached());
        assertEq(STUCK_CURVE.graduationState(), 0);

        vm.expectRevert();
        STUCK_CURVE.graduate();

        TopBlastCurve implementation = new TopBlastCurve();
        vm.prank(CURVE_BEACON.owner());
        CURVE_BEACON.upgradeTo(address(implementation));

        uint256 gasBefore = gasleft();
        vm.prank(address(0x4EE9E4));
        STUCK_CURVE.graduate();
        emit log_named_uint("graduate gas", gasBefore - gasleft());

        assertEq(STUCK_CURVE.graduationState(), 2);
        assertTrue(STUCK_CURVE.graduationPool() != address(0));
        assertEq(STUCK_CURVE.nativeRaised(), 0);
        assertEq(IERC20(STUCK_CURVE.token()).balanceOf(address(STUCK_CURVE)), 0);
    }
}
