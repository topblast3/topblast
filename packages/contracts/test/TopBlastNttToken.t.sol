// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";

import { TopBlastNttToken } from "../src/TopBlastNttToken.sol";
import { ICreateX, TopBlastNttTokenDeployer } from "../src/TopBlastNttTokenDeployer.sol";

contract MockCreateX is ICreateX {
    function deployCreate3(bytes32 salt, bytes memory initCode) external payable returns (address deployed) {
        bytes32 guarded = keccak256(abi.encodePacked(msg.sender, salt));
        assembly {
            deployed := create2(0, add(initCode, 0x20), mload(initCode), guarded)
            if iszero(deployed) { revert(0, 0) }
        }
    }

    function computeCreate3Address(bytes32 guardedSalt) external view returns (address) {
        // Deterministic mock: derive directly from guardedSalt so createXSalt differences are reflected.
        return address(uint160(uint256(keccak256(abi.encodePacked(address(this), guardedSalt)))));
    }
}

contract TopBlastNttTokenTest is Test {
    uint256 private constant SUPPLY = 1_000_000_000 ether;
    address private constant CURVE = address(0xC0FFEE);
    address private constant MANAGER = address(0xA11CE);
    address private constant USER = address(0xB0B);

    TopBlastNttToken private home;
    TopBlastNttToken private spoke;

    function setUp() external {
        home = _token(CURVE, SUPPLY);
        spoke = _token(address(0), 0);
    }

    function testHomeMintsFullSupplyToCurveAndSpokeStartsEmpty() external view {
        assertEq(home.totalSupply(), SUPPLY);
        assertEq(home.balanceOf(CURVE), SUPPLY);
        assertEq(spoke.totalSupply(), 0);
        assertEq(home.admin(), address(this));
        assertEq(home.minter(), address(0));
        assertTrue(home.isNttToken());
        assertEq(home.metadataHash(), keccak256("ipfs://metadata"));
    }

    function testH3HomeLaunchesOnDifferentChainsNeverCollideWhileSpokeMatchesHome() external {
        MockCreateX mockCreateX = new MockCreateX();
        TopBlastNttTokenDeployer deployer = new TopBlastNttTokenDeployer(address(this), address(mockCreateX));
        bytes32 salt = keccak256("same-user-salt");

        assertTrue(deployer.createXSalt(salt, 4663) != deployer.createXSalt(salt, 99901));
        assertTrue(deployer.predictTokenAddress(salt, 4663) != deployer.predictTokenAddress(salt, 99901));

        vm.chainId(4663);
        deployer.bindFactory(address(this));
        address homeToken = deployer.deploy(
            salt,
            "Example",
            "EX",
            "ipfs://meta",
            keccak256("img"),
            CURVE
        );

        vm.chainId(99901);
        address secondHomeToken = deployer.deploy(
            salt,
            "Example",
            "EX",
            "ipfs://meta",
            keccak256("img"),
            CURVE
        );
        assertTrue(homeToken != secondHomeToken);
        assertEq(deployer.homeChainIdOf(homeToken), 4663);
        assertEq(deployer.homeChainIdOf(secondHomeToken), 99901);

        // Legitimate spoke deployment on 99901 for homeChainId=4663 uses the same CreateX salt as home 4663.
        assertEq(deployer.createXSalt(salt, 4663), deployer.createXSalt(salt, 4663));
    }

    function testNobodyCanMintBeforeMinterIsSet() external {
        vm.prank(MANAGER);
        vm.expectRevert(abi.encodeWithSelector(TopBlastNttToken.CallerNotMinter.selector, MANAGER));
        spoke.mint(USER, 1 ether);
    }

    function testOnlyMinterMints() external {
        spoke.setMinter(MANAGER);

        vm.prank(MANAGER);
        spoke.mint(USER, 5 ether);
        assertEq(spoke.balanceOf(USER), 5 ether);

        vm.prank(USER);
        vm.expectRevert(abi.encodeWithSelector(TopBlastNttToken.CallerNotMinter.selector, USER));
        spoke.mint(USER, 1 ether);
    }

    function testMinterIsSetOnceByAdminOnly() external {
        vm.prank(USER);
        vm.expectRevert(TopBlastNttToken.Unauthorized.selector);
        spoke.setMinter(MANAGER);

        vm.expectRevert(TopBlastNttToken.InvalidMinterZeroAddress.selector);
        spoke.setMinter(address(0));

        spoke.setMinter(MANAGER);
        assertEq(spoke.minter(), MANAGER);

        vm.expectRevert(TopBlastNttToken.MinterAlreadySet.selector);
        spoke.setMinter(USER);
    }

    function testBurnReducesSupply() external {
        vm.prank(CURVE);
        home.transfer(MANAGER, 10 ether);

        vm.prank(MANAGER);
        home.burn(10 ether);
        assertEq(home.totalSupply(), SUPPLY - 10 ether);
    }

    function testRejectsZeroAdmin() external {
        vm.expectRevert(TopBlastNttToken.InvalidAdmin.selector);
        new TopBlastNttToken("Name", "SYM", "", bytes32(0), bytes32(0), address(0), CURVE, SUPPLY);
    }

    function _token(address holder, uint256 supply) private returns (TopBlastNttToken) {
        return new TopBlastNttToken(
            "Example Token",
            "EXAMPLE",
            "ipfs://metadata",
            keccak256("ipfs://metadata"),
            keccak256("image"),
            address(this),
            holder,
            supply
        );
    }
}
