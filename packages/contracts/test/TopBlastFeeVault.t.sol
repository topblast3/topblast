// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { ERC1967Proxy } from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";

import { TopBlastFeeVault } from "../src/TopBlastFeeVault.sol";

contract ForceNative {
    constructor() payable { }

    function force(address payable recipient) external {
        selfdestruct(recipient);
    }
}

contract TopBlastFeeVaultTest is Test {
    address private constant OWNER = address(0xA11CE);
    address private constant TREASURY = address(0xCAFE);
    address private constant CREATOR = address(0xC0FFEE);
    address private constant OPERATOR = address(0xB0B);

    TopBlastFeeVault private vault;

    function setUp() external {
        TopBlastFeeVault implementation = new TopBlastFeeVault();
        bytes memory data = abi.encodeCall(implementation.initialize, (OWNER, TREASURY));
        vault = TopBlastFeeVault(payable(address(new ERC1967Proxy(address(implementation), data))));

        vm.prank(OWNER);
        vault.setDepositor(address(this), true);
    }

    function testSeparatesCreatorTreasuryAndBuybackAccounting() external {
        vault.depositCreatorFee{ value: 1 ether }(address(0xBEEF), CREATOR);
        vault.depositProtocolFee{ value: 1 ether }(address(0xBEEF));
        vault.depositProtectionFee{ value: 0.5 ether }(address(0xBEEF));

        assertEq(vault.creatorBalance(CREATOR), 1 ether);
        assertEq(vault.treasuryBalance(), 0.2 ether);
        assertEq(vault.buybackBalance(), 0.8 ether);
        assertEq(vault.protectionBalance(), 0.5 ether);
        assertEq(vault.accountedBalance(), 2.5 ether);
    }

    function testCreatorCanClaimToChosenRecipient() external {
        address payable recipient = payable(address(0x1234));
        vault.depositCreatorFee{ value: 1 ether }(address(0xBEEF), CREATOR);

        vm.prank(CREATOR);
        vault.claimCreatorFee(recipient);

        assertEq(recipient.balance, 1 ether);
        assertEq(vault.creatorBalance(CREATOR), 0);
    }

    function testBuybackWithdrawalIsCapped() external {
        vault.depositProtocolFee{ value: 1 ether }(address(0xBEEF));

        vm.prank(OWNER);
        vault.setBuybackOperator(OPERATOR, 0.25 ether);

        vm.prank(OPERATOR);
        vm.expectRevert(TopBlastFeeVault.BuybackCapExceeded.selector);
        vault.claimBuybackFee(payable(OPERATOR), 0.3 ether);

        vm.prank(OPERATOR);
        vault.claimBuybackFee(payable(OPERATOR), 0.25 ether);
        assertEq(OPERATOR.balance, 0.25 ether);
    }

    function testForcedNativeIsSurplusAndDoesNotChangeAccounting() external {
        vault.depositProtocolFee{ value: 1 ether }(address(0xBEEF));
        ForceNative forceNative = new ForceNative{ value: 0.5 ether }();
        forceNative.force(payable(address(vault)));

        assertEq(vault.accountedBalance(), 1 ether);
        assertEq(vault.surplusBalance(), 0.5 ether);

        vm.prank(OWNER);
        vault.sweepSurplus();
        assertEq(TREASURY.balance, 0.5 ether);
    }

    function testUnauthorizedDepositsRevert() external {
        address unauthorized = address(0xBAD);
        vm.deal(unauthorized, 1 ether);
        vm.prank(unauthorized);
        vm.expectRevert(TopBlastFeeVault.UnauthorizedDepositor.selector);
        vault.depositProtocolFee{ value: 1 ether }(address(0xBEEF));
    }
}
