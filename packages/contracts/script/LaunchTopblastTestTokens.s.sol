// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Script } from "forge-std/Script.sol";
import { console2 } from "forge-std/console2.sol";

import { TopBlastLaunchFactory } from "../src/TopBlastLaunchFactory.sol";
import { TopBlastToken } from "../src/TopBlastToken.sol";
import {
    FeeDestination,
    FeeDestinationType,
    LaunchParams
} from "../src/libraries/TopBlastTypes.sol";

/// @notice Launches three canary tokens on a supported Topblast testnet.
contract LaunchTopblastTestTokens is Script {
    uint256 private constant ROBINHOOD_TESTNET_CHAIN_ID = 46_630;
    uint256 private constant ELYSIUM_TESTNET_CHAIN_ID = 99_801;
    uint256 private constant EXPECTED_TOTAL_SUPPLY = 1_000_000_000 ether;

    string private constant ATLAS_METADATA =
        "data:application/json,%7B%22name%22%3A%22Topblast%20Atlas%22%2C%22symbol%22%3A%22ATLAS%22%2C%22description%22%3A%22Topblast%20testnet%20canary%20token.%22%7D";
    string private constant NOVA_METADATA =
        "data:application/json,%7B%22name%22%3A%22Topblast%20Nova%22%2C%22symbol%22%3A%22NOVA%22%2C%22description%22%3A%22Topblast%20testnet%20canary%20token.%22%7D";
    string private constant ORBIT_METADATA =
        "data:application/json,%7B%22name%22%3A%22Topblast%20Orbit%22%2C%22symbol%22%3A%22ORBIT%22%2C%22description%22%3A%22Topblast%20testnet%20canary%20token.%22%7D";

    function run() external {
        require(
            block.chainid == ROBINHOOD_TESTNET_CHAIN_ID || block.chainid == ELYSIUM_TESTNET_CHAIN_ID,
            "Unsupported Topblast testnet"
        );

        uint256 deployerKey = vm.envUint("TOPBLAST_DEPLOYER_PRIVATE_KEY");
        address treasury = vm.envAddress("TOPBLAST_TREASURY_ADDRESS");
        TopBlastLaunchFactory factory =
            TopBlastLaunchFactory(payable(vm.envAddress("TOPBLAST_FACTORY_ADDRESS")));
        require(factory.active(), "Topblast factory is not active");

        vm.startBroadcast(deployerKey);
        _launch(factory, treasury, "Topblast Atlas", "ATLAS", "atlas", ATLAS_METADATA);
        _launch(factory, treasury, "Topblast Nova", "NOVA", "nova", NOVA_METADATA);
        _launch(factory, treasury, "Topblast Orbit", "ORBIT", "orbit", ORBIT_METADATA);
        vm.stopBroadcast();
    }

    function _launch(
        TopBlastLaunchFactory factory,
        address feeRecipient,
        string memory name,
        string memory symbol,
        string memory slug,
        string memory metadataUri
    ) private {
        LaunchParams memory params = LaunchParams({
            name: name,
            symbol: symbol,
            metadataURI: metadataUri,
            quote: address(0),
            feeRecipient: feeRecipient,
            creatorFeeBps: 100,
            feeDestination: FeeDestination({ kind: FeeDestinationType.Wallet, buybackBps: 0 }),
            openingBuyNative: 0,
            openingBuyMinTokens: 0
        });
        (address token, address curve) = factory.launch(
            params,
            keccak256(bytes(string.concat("TOPBLAST_TESTNET_IMAGE_", slug))),
            keccak256(bytes(string.concat("TOPBLAST_TESTNET_LAUNCH_", slug)))
        );

        require(token.code.length > 45, "Token runtime resembles a minimal proxy");
        require(TopBlastToken(token).totalSupply() == EXPECTED_TOTAL_SUPPLY, "Invalid token supply");
        require(factory.curveForToken(token) == curve, "Token route is not registered");
        console2.log(symbol, token);
        console2.log("curve", curve);
    }
}
