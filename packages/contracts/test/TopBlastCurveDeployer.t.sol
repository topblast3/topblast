// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { UpgradeableBeacon } from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";

import { TopBlastCurve } from "../src/TopBlastCurve.sol";
import { TopBlastCurveDeployer } from "../src/TopBlastCurveDeployer.sol";
import {
    FeeDestination,
    FeeDestinationType,
    LaunchConfig,
    ProtectionConfig
} from "../src/libraries/TopBlastTypes.sol";

contract TopBlastCurveDeployerTest is Test {
    address private constant CREATOR = address(0xC0FFEE);
    address private constant TIMELOCK = address(0x71CE10C);
    address private constant VAULT = address(0xFEE);

    TopBlastCurveDeployer private deployer;
    UpgradeableBeacon private beacon;

    function setUp() external {
        TopBlastCurve implementation = new TopBlastCurve();
        beacon = new UpgradeableBeacon(address(implementation), address(this));
        deployer = new TopBlastCurveDeployer(address(this), address(beacon));
        deployer.bindFactory(address(this));
    }

    function testDeploysCurveAtPredictedAddress() external {
        bytes32 salt = keccak256("TOPBLAST_CURVE_TEST");
        bytes memory initializer = _initializer();
        address predicted = deployer.predict(salt, initializer);
        address deployed = deployer.deploy(salt, initializer);

        assertEq(deployed, predicted);
        assertEq(TopBlastCurve(payable(deployed)).creator(), CREATOR);
        assertEq(TopBlastCurve(payable(deployed)).factory(), address(this));
    }

    function testOnlyBoundFactoryCanDeploy() external {
        vm.prank(address(0xBAD));
        vm.expectRevert(TopBlastCurveDeployer.Unauthorized.selector);
        deployer.deploy(keccak256("unauthorized"), _initializer());
    }

    function testTimelockOwnsAndControlsCurveImplementation() external {
        beacon.transferOwnership(TIMELOCK);
        TopBlastCurve replacement = new TopBlastCurve();

        vm.expectRevert();
        beacon.upgradeTo(address(replacement));

        vm.prank(TIMELOCK);
        beacon.upgradeTo(address(replacement));

        assertEq(beacon.owner(), TIMELOCK);
        assertEq(beacon.implementation(), address(replacement));
        assertEq(deployer.beacon(), address(beacon));
    }

    function _initializer() private view returns (bytes memory) {
        return abi.encodeCall(
            TopBlastCurve.initialize,
            (
                address(this),
                CREATOR,
                address(0),
                CREATOR,
                VAULT,
                0,
                LaunchConfig({
                    graduationThresholdNative: 0.62 ether,
                    virtualNativeReserve: 0.248 ether,
                    virtualTokenReserve: 1_000_000_000 ether,
                    sniperTaxStartBps: 0,
                    sniperTaxDecaySeconds: 0,
                    maxWalletBps: 0,
                    maxWalletWindowSeconds: 0,
                    launchFeeNative: 0
                }),
                FeeDestination({ kind: FeeDestinationType.Wallet, buybackBps: 0 }),
                ProtectionConfig({
                    policyId: bytes32(0),
                    windowSeconds: 0,
                    maxBuyBpsPerTransaction: 0,
                    maxBuyBpsPerAddress: 0
                })
            )
        );
    }
}
