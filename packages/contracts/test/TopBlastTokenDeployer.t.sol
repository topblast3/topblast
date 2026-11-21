// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";

import { TopBlastToken } from "../src/TopBlastToken.sol";
import { TopBlastTokenDeployer } from "../src/TopBlastTokenDeployer.sol";

contract FactoryCaller {
    function deployToken(TopBlastTokenDeployer deployer, bytes32 salt, address curve)
        external
        returns (address)
    {
        return deployer.deploy(
            salt, "Example Token", "EXAMPLE", "ipfs://metadata", keccak256("image"), curve
        );
    }
}

contract TopBlastTokenDeployerTest is Test {
    bytes32 private constant SALT = keccak256("TOPBLAST_TOKEN");
    address private constant CURVE = address(0xC0FFEE);

    TopBlastTokenDeployer private deployer;
    FactoryCaller private factory;

    function setUp() external {
        deployer = new TopBlastTokenDeployer(address(this));
        factory = new FactoryCaller();
        deployer.bindFactory(address(factory));
    }

    function testDeploysAtPredictedAddress() external {
        address predicted = deployer.predictTokenAddress(
            SALT, "Example Token", "EXAMPLE", "ipfs://metadata", keccak256("image"), CURVE
        );
        address deployed = factory.deployToken(deployer, SALT, CURVE);

        assertEq(deployed, predicted);
        assertEq(TopBlastToken(deployed).balanceOf(CURVE), 1_000_000_000 ether);
    }

    function testLaunchedTokenIsNotAProxyOrClone() external {
        address deployed = factory.deployToken(deployer, SALT, CURVE);
        bytes32 implementationSlot = bytes32(uint256(keccak256("eip1967.proxy.implementation")) - 1);
        bytes32 beaconSlot = bytes32(uint256(keccak256("eip1967.proxy.beacon")) - 1);

        assertEq(vm.load(deployed, implementationSlot), bytes32(0));
        assertEq(vm.load(deployed, beaconSlot), bytes32(0));
        assertGt(deployed.code.length, 45);
    }

    function testRejectsCallerOtherThanFactory() external {
        vm.expectRevert(TopBlastTokenDeployer.Unauthorized.selector);
        deployer.deploy(SALT, "Example", "EX", "ipfs://metadata", bytes32(0), CURVE);
    }

    function testCannotBindFactoryTwice() external {
        vm.expectRevert(TopBlastTokenDeployer.AlreadyBound.selector);
        deployer.bindFactory(address(factory));
    }
}
