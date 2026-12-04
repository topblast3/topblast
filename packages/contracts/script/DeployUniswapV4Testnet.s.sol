// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Script } from "forge-std/Script.sol";
import { console2 } from "forge-std/console2.sol";
import { IPoolManager } from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import { PoolManager } from "@uniswap/v4-core/src/PoolManager.sol";
import { PositionDescriptor } from "@uniswap/v4-periphery/src/PositionDescriptor.sol";
import { PositionManager } from "@uniswap/v4-periphery/src/PositionManager.sol";
import { IPositionDescriptor } from "@uniswap/v4-periphery/src/interfaces/IPositionDescriptor.sol";
import { IWETH9 } from "@uniswap/v4-periphery/src/interfaces/external/IWETH9.sol";
import { IAllowanceTransfer } from "permit2/src/interfaces/IAllowanceTransfer.sol";

/// @notice Deploys the unmodified Uniswap v4 PoolManager, PositionDescriptor and PositionManager
/// on Elysium Testnet, where Uniswap has no official v4 deployment (docs/adr/0003). Elysium
/// mainnet uses the official Uniswap deployment instead. Run once, then put the logged
/// addresses in TOPBLAST_V4_POOL_MANAGER_99801 and TOPBLAST_V4_POSITION_MANAGER_99801.
contract DeployUniswapV4Testnet is Script {
    uint256 private constant ELYSIUM_TESTNET_CHAIN_ID = 99_801;
    /// @dev Canonical WHYPE on Elysium Testnet (Kinetiq contract-addresses page).
    address private constant ELYSIUM_TESTNET_WHYPE = 0xCD57F65c2B0e5881CFC2E609F7CD53b746E1F234;
    /// @dev Same gas limit Uniswap uses for PositionManager unsubscribe callbacks.
    uint256 private constant UNSUBSCRIBE_GAS_LIMIT = 300_000;

    function run()
        external
        returns (PoolManager poolManager, PositionDescriptor descriptor, PositionManager positionManager)
    {
        require(block.chainid == ELYSIUM_TESTNET_CHAIN_ID, "Only for Elysium Testnet");

        uint256 deployerKey = vm.envUint("TOPBLAST_DEPLOYER_PRIVATE_KEY");
        address permit2 = vm.envAddress("TOPBLAST_V4_PERMIT2");
        require(permit2.code.length > 0, "Permit2 has no code on Elysium Testnet");
        require(ELYSIUM_TESTNET_WHYPE.code.length > 0, "WHYPE has no code on Elysium Testnet");
        require(vm.addr(deployerKey).balance > 0, "Deployer has no testnet HYPE");

        vm.startBroadcast(deployerKey);
        poolManager = new PoolManager(vm.addr(deployerKey));
        descriptor = new PositionDescriptor(
            IPoolManager(address(poolManager)), ELYSIUM_TESTNET_WHYPE, bytes32("HYPE")
        );
        positionManager = new PositionManager(
            IPoolManager(address(poolManager)),
            IAllowanceTransfer(permit2),
            UNSUBSCRIBE_GAS_LIMIT,
            IPositionDescriptor(address(descriptor)),
            IWETH9(ELYSIUM_TESTNET_WHYPE)
        );
        vm.stopBroadcast();

        console2.log("Uniswap v4 deployed on Elysium Testnet");
        console2.log("PoolManager", address(poolManager));
        console2.log("PositionDescriptor", address(descriptor));
        console2.log("PositionManager", address(positionManager));
        console2.log("Permit2", permit2);
    }
}
