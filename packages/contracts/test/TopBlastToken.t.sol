// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";

import { TopBlastToken } from "../src/TopBlastToken.sol";
import { TopBlastConstants } from "../src/libraries/TopBlastConstants.sol";

contract TopBlastTokenTest is Test {
    address private constant CURVE = address(0xC0FFEE);
    bytes32 private constant IMAGE_HASH = keccak256("image");
    string private constant METADATA_URI = "ipfs://metadata";

    TopBlastToken private token;

    function setUp() external {
        token = new TopBlastToken(
            "Example Token",
            "EXAMPLE",
            METADATA_URI,
            keccak256(bytes(METADATA_URI)),
            IMAGE_HASH,
            CURVE
        );
    }

    function testMintsFixedSupplyToCurve() external view {
        assertEq(token.totalSupply(), TopBlastConstants.TOTAL_SUPPLY);
        assertEq(token.balanceOf(CURVE), TopBlastConstants.TOTAL_SUPPLY);
    }

    function testStoresMetadata() external view {
        assertEq(token.name(), "Example Token");
        assertEq(token.symbol(), "EXAMPLE");
        assertEq(token.metadataURI(), METADATA_URI);
        assertEq(token.tokenURI(), METADATA_URI);
        assertEq(token.metadataHash(), keccak256(bytes(METADATA_URI)));
        assertEq(token.imageHash(), IMAGE_HASH);
        assertEq(token.metadataVersion(), 2);
    }

    function testRejectsZeroCurve() external {
        vm.expectRevert(TopBlastToken.InvalidCurve.selector);
        new TopBlastToken("Example", "EX", METADATA_URI, bytes32(0), IMAGE_HASH, address(0));
    }
}
