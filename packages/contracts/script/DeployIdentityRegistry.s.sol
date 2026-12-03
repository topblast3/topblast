// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Script } from "forge-std/Script.sol";
import { console2 } from "forge-std/console2.sol";

import { TopBlastIdentityRegistry } from "../src/TopBlastIdentityRegistry.sol";

/// @notice Deploys the identity registry on its own (it is not wired into any other
///         contract) and sets the attester, so attestations can be written by the
///         backend's ATTESTER_V2 key while the owner stays the deployer or Safe.
/// @dev Env: TOPBLAST_DEPLOYER_PRIVATE_KEY, TOPBLAST_ATTESTER_ADDRESS, and optionally
///      TOPBLAST_IDENTITY_REGISTRY_OWNER (Safe) to start a two-step ownership transfer.
contract DeployIdentityRegistry is Script {
    function run() external returns (TopBlastIdentityRegistry registry) {
        uint256 deployerKey = vm.envUint("TOPBLAST_DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);
        address attester = vm.envAddress("TOPBLAST_ATTESTER_ADDRESS");
        address finalOwner = vm.envOr("TOPBLAST_IDENTITY_REGISTRY_OWNER", address(0));
        require(attester != address(0) && attester != deployer, "Use a dedicated attester");

        vm.startBroadcast(deployerKey);
        registry = new TopBlastIdentityRegistry(deployer);
        registry.setAttester(attester);
        if (finalOwner != address(0) && finalOwner != deployer) {
            registry.transferOwnership(finalOwner);
        }
        vm.stopBroadcast();

        console2.log("IdentityRegistry", address(registry));
        console2.log("Attester", attester);
        console2.log("DeploymentBlock", block.number);
        if (finalOwner != address(0) && finalOwner != deployer) {
            console2.log("PendingOwner (must call acceptOwnership)", finalOwner);
        }
    }
}
