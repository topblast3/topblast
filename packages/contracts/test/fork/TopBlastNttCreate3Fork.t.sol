// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";

import { TopBlastNttToken } from "../../src/TopBlastNttToken.sol";
import { TopBlastNttTokenDeployer } from "../../src/TopBlastNttTokenDeployer.sol";

interface ICreateXCreate2 {
    function deployCreate2(bytes32 salt, bytes memory initCode)
        external
        payable
        returns (address newContract);
}

/// @dev Stands in for a burning-mode Wormhole NttManager in minter checks.
contract MockNttManager {
    address public immutable token;
    uint8 public immutable mode;

    constructor(address token_, uint8 mode_) {
        token = token_;
        mode = mode_;
    }

    function getMode() external view returns (uint8) {
        return mode;
    }
}

/// @notice NTT Mode on the real Robinhood Chain (4663) and Elysium (99901) mainnets, through the
/// official CreateX at 0xba5E…a5Ed: the NTT token deployer lands at one address on both chains,
/// and a launch salt yields the same token address on both, with the full supply on the home
/// curve and zero on the spoke. Runs only with TOPBLAST_NTT_ROBINHOOD_FORK_RPC_URL and
/// TOPBLAST_NTT_ELYSIUM_FORK_RPC_URL set.
contract TopBlastNttCreate3ForkTest is Test {
    address private constant CREATEX = 0xba5Ed099633D3B313e4D5F7bdc1305d3c28ba5Ed;
    uint256 private constant ROBINHOOD = 4663;
    uint256 private constant ELYSIUM = 99_901;
    address private constant CURVE = address(0xC0FFEE);
    address private constant KEEPER = address(0xBEEF);
    bytes32 private constant LAUNCH_SALT = keccak256("TOPBLAST_TOKEN:ntt-fork");

    uint256 private robinhoodFork;
    uint256 private elysiumFork;
    bool private enabled;

    function setUp() external {
        string memory robinhoodRpc = vm.envOr("TOPBLAST_NTT_ROBINHOOD_FORK_RPC_URL", string(""));
        string memory elysiumRpc = vm.envOr("TOPBLAST_NTT_ELYSIUM_FORK_RPC_URL", string(""));
        if (bytes(robinhoodRpc).length == 0 || bytes(elysiumRpc).length == 0) return;

        robinhoodFork = vm.createFork(robinhoodRpc);
        elysiumFork = vm.createFork(elysiumRpc);
        enabled = true;
    }

    function testDeployerAndTokenShareAddressAcrossChains() external {
        if (!enabled) return;

        vm.selectFork(robinhoodFork);
        assertEq(block.chainid, ROBINHOOD);
        TopBlastNttTokenDeployer homeDeployer = _deployDeployer();
        homeDeployer.bindFactory(address(this));
        address predicted = homeDeployer.predictTokenAddress(LAUNCH_SALT);
        address homeToken = homeDeployer.deploy(
            LAUNCH_SALT, "Example Token", "EXAMPLE", "ipfs://metadata", keccak256("image"), CURVE
        );

        vm.selectFork(elysiumFork);
        assertEq(block.chainid, ELYSIUM);
        TopBlastNttTokenDeployer spokeDeployer = _deployDeployer();
        spokeDeployer.setExpander(KEEPER, true);
        vm.prank(KEEPER);
        address spokeToken = spokeDeployer.deploySpoke(
            LAUNCH_SALT, "Example Token", "EXAMPLE", "ipfs://metadata", keccak256("image"), ROBINHOOD
        );

        assertEq(address(spokeDeployer), address(homeDeployer), "deployer address differs");
        assertEq(homeToken, predicted, "prediction mismatch");
        assertEq(spokeToken, homeToken, "token address differs");
        assertEq(TopBlastNttToken(spokeToken).totalSupply(), 0);
        assertEq(spokeDeployer.homeChainIdOf(spokeToken), ROBINHOOD);

        vm.selectFork(robinhoodFork);
        assertEq(TopBlastNttToken(homeToken).balanceOf(CURVE), 1_000_000_000 ether);
        assertEq(homeDeployer.homeChainIdOf(homeToken), ROBINHOOD);
    }

    function testMinterMustBeBurningManagerOfTheToken() external {
        if (!enabled) return;

        vm.selectFork(elysiumFork);
        TopBlastNttTokenDeployer deployer = _deployDeployer();
        deployer.setExpander(KEEPER, true);
        vm.startPrank(KEEPER);
        address token = deployer.deploySpoke(
            LAUNCH_SALT, "Example Token", "EXAMPLE", "ipfs://metadata", bytes32(0), ROBINHOOD
        );

        address locking = address(new MockNttManager(token, 0));
        vm.expectRevert(TopBlastNttTokenDeployer.InvalidMinter.selector);
        deployer.setMinter(token, locking);

        address otherToken = address(new MockNttManager(address(0xDEAD), 1));
        vm.expectRevert(TopBlastNttTokenDeployer.InvalidMinter.selector);
        deployer.setMinter(token, otherToken);

        address manager = address(new MockNttManager(token, 1));
        deployer.setMinter(token, manager);
        vm.stopPrank();
        assertEq(TopBlastNttToken(token).minter(), manager);

        vm.prank(address(0xBAD));
        vm.expectRevert(TopBlastNttTokenDeployer.Unauthorized.selector);
        deployer.setMinter(token, manager);
    }

    function testOnlyFactoryAndExpandersDeploy() external {
        if (!enabled) return;

        vm.selectFork(robinhoodFork);
        TopBlastNttTokenDeployer deployer = _deployDeployer();
        vm.expectRevert(TopBlastNttTokenDeployer.Unauthorized.selector);
        deployer.deploy(LAUNCH_SALT, "A", "A", "", bytes32(0), CURVE);

        vm.expectRevert(TopBlastNttTokenDeployer.Unauthorized.selector);
        deployer.deploySpoke(LAUNCH_SALT, "A", "A", "", bytes32(0), ELYSIUM);

        deployer.setExpander(KEEPER, true);
        vm.prank(KEEPER);
        vm.expectRevert(TopBlastNttTokenDeployer.InvalidChain.selector);
        deployer.deploySpoke(LAUNCH_SALT, "A", "A", "", bytes32(0), ROBINHOOD);
    }

    /// @dev Same caller, salt and init code on both forks, so the same CREATE2 address.
    function _deployDeployer() private returns (TopBlastNttTokenDeployer) {
        bytes32 salt = bytes32(
            abi.encodePacked(address(this), bytes1(0x00), bytes11(keccak256("TOPBLAST_NTT_DEPLOYER")))
        );
        bytes memory initCode = bytes.concat(
            type(TopBlastNttTokenDeployer).creationCode, abi.encode(address(this), CREATEX)
        );
        return TopBlastNttTokenDeployer(ICreateXCreate2(CREATEX).deployCreate2(salt, initCode));
    }
}
