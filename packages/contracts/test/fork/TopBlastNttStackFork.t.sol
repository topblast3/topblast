// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { Vm } from "forge-std/Vm.sol";

import { DeployTopblastNttStack } from "../../script/DeployTopblastNttStack.s.sol";
import { TopBlastCurve } from "../../src/TopBlastCurve.sol";
import { TopBlastNttToken } from "../../src/TopBlastNttToken.sol";
import { TopBlastNttTokenDeployer } from "../../src/TopBlastNttTokenDeployer.sol";
import {
    FeeDestination,
    FeeDestinationType,
    LaunchParams
} from "../../src/libraries/TopBlastTypes.sol";

/// @notice Dry-run of script/DeployTopblastNttStack.s.sol on forks of the real Robinhood Chain
/// (4663) and Elysium (99901) mainnets with a throwaway deployer key: the NTT stack deploys and
/// activates next to the live core on both chains, the NTT token deployer has the same address on
/// both, a real NTT launch through the new factory puts the full supply on a live curve, and the
/// keeper then deploys the same CA on Elysium with zero supply. Nothing is broadcast. Runs only
/// with TOPBLAST_NTT_ROBINHOOD_FORK_RPC_URL and TOPBLAST_NTT_ELYSIUM_FORK_RPC_URL set.
contract TopBlastNttStackForkTest is Test {
    uint256 private constant DEPLOYER_KEY = uint256(keccak256("topblast.ntt.fork.deployer"));
    address private constant KEEPER = address(0xBEEF);
    address private constant CREATOR = address(0xC0DE);

    uint256 private robinhoodFork;
    uint256 private elysiumFork;
    bool private enabled;

    function setUp() external {
        string memory robinhoodRpc = vm.envOr("TOPBLAST_NTT_ROBINHOOD_FORK_RPC_URL", string(""));
        string memory elysiumRpc = vm.envOr("TOPBLAST_NTT_ELYSIUM_FORK_RPC_URL", string(""));
        if (bytes(robinhoodRpc).length == 0 || bytes(elysiumRpc).length == 0) return;

        robinhoodFork = vm.createFork(robinhoodRpc);
        elysiumFork = vm.createFork(elysiumRpc);
        vm.setEnv("TOPBLAST_DEPLOYER_PRIVATE_KEY", vm.toString(DEPLOYER_KEY));
        vm.setEnv("TOPBLAST_NTT_EXPANDER_ADDRESS", vm.toString(KEEPER));
        vm.setEnv("TOPBLAST_SAFE_ADDRESS", vm.toString(address(0)));
        enabled = true;
    }

    function testStackDeploysOnBothChainsAndLaunchKeepsCaAcrossChains() external {
        if (!enabled) return;

        vm.selectFork(robinhoodFork);
        DeployTopblastNttStack.NttStack memory home = _runScript();
        (address token, bytes32 salt) = _launch(home);
        assertEq(TopBlastNttToken(token).totalSupply(), 1_000_000_000 ether);
        assertEq(TopBlastNttToken(token).balanceOf(home.factory.curveForToken(token)), 1_000_000_000 ether);
        assertTrue(home.tokenDeployer.isNttToken(token));
        assertEq(home.tokenDeployer.homeChainIdOf(token), 4663);

        vm.selectFork(elysiumFork);
        DeployTopblastNttStack.NttStack memory spoke = _runScript();
        assertEq(
            address(spoke.tokenDeployer), address(home.tokenDeployer), "NTT deployer differs"
        );

        vm.prank(KEEPER);
        address spokeToken = spoke.tokenDeployer.deploySpoke(
            salt, "Multichain Test", "MULTI", "ipfs://multichain-test", keccak256("image"), 4663
        );
        assertEq(spokeToken, token, "CA differs between Robinhood and Elysium");
        assertEq(TopBlastNttToken(spokeToken).totalSupply(), 0);
    }

    function _runScript() private returns (DeployTopblastNttStack.NttStack memory stack) {
        vm.deal(vm.addr(DEPLOYER_KEY), 10 ether);
        DeployTopblastNttStack script = new DeployTopblastNttStack();
        stack = script.run();

        assertTrue(stack.factory.active());
        assertEq(stack.factory.wiringStatus(), stack.factory.REQUIRED_WIRING());
        assertEq(stack.tokenDeployer.factory(), address(stack.factory));
        assertTrue(stack.tokenDeployer.isExpander(KEEPER));
        assertEq(stack.tokenDeployer.owner(), vm.addr(DEPLOYER_KEY));
        assertEq(address(stack.tokenDeployer), script.predictTokenDeployer(vm.addr(DEPLOYER_KEY)));
    }

    function _launch(DeployTopblastNttStack.NttStack memory stack)
        private
        returns (address token, bytes32 salt)
    {
        LaunchParams memory params = LaunchParams({
            name: "Multichain Test",
            symbol: "MULTI",
            metadataURI: "ipfs://multichain-test",
            quote: address(0),
            feeRecipient: CREATOR,
            creatorFeeBps: 500,
            feeDestination: FeeDestination({ kind: FeeDestinationType.Wallet, buybackBps: 0 }),
            openingBuyNative: 0,
            openingBuyMinTokens: 0
        });

        vm.recordLogs();
        vm.prank(CREATOR);
        address curve;
        (token, curve) = stack.factory.launch(params, keccak256("image"), keccak256("user-salt"));
        assertEq(TopBlastCurve(payable(curve)).token(), token);

        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 topic = TopBlastNttTokenDeployer.NttTokenDeployed.selector;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter == address(stack.tokenDeployer) && logs[i].topics[0] == topic) {
                salt = logs[i].topics[2];
            }
        }
        assertTrue(salt != bytes32(0), "NttTokenDeployed not emitted");
    }
}
