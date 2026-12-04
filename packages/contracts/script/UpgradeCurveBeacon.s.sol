// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Script } from "forge-std/Script.sol";
import { console2 } from "forge-std/console2.sol";
import { UpgradeableBeacon } from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";

import { TopBlastCurve } from "../src/TopBlastCurve.sol";

/// @notice Deploys the current TopBlastCurve implementation and points the curve beacon at it,
/// upgrading every curve (live and future) in one step. Robinhood testnet only; the deployer
/// must own the beacon. A mainnet upgrade goes through the timelock and is out of scope here.
/// The new implementation must keep the storage layout (`forge inspect TopBlastCurve
/// storageLayout`); this upgrade only changes graduate() so a stuck curve can graduate.
contract UpgradeCurveBeacon is Script {
    uint256 private constant ROBINHOOD_TESTNET_CHAIN_ID = 46_630;

    function run() external returns (address implementation) {
        require(block.chainid == ROBINHOOD_TESTNET_CHAIN_ID, "Robinhood testnet (46630) only");

        uint256 deployerKey = vm.envUint("TOPBLAST_DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);
        UpgradeableBeacon beacon = UpgradeableBeacon(vm.envAddress("TOPBLAST_CURVE_BEACON_ADDRESS"));
        address previous = beacon.implementation();
        require(beacon.owner() == deployer, "Deployer does not own the curve beacon");

        vm.startBroadcast(deployerKey);
        implementation = address(new TopBlastCurve());
        beacon.upgradeTo(implementation);
        vm.stopBroadcast();

        require(beacon.implementation() == implementation, "Beacon upgrade failed");
        console2.log("CurveBeacon", address(beacon));
        console2.log("Previous curve implementation", previous);
        console2.log("New curve implementation", implementation);
    }
}
