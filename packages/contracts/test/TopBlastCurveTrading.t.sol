// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { ERC1967Proxy } from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";

import { TopBlastCurve } from "../src/TopBlastCurve.sol";
import { TopBlastFeeVault } from "../src/TopBlastFeeVault.sol";
import { TopBlastToken } from "../src/TopBlastToken.sol";
import {
    FeeDestination,
    FeeDestinationType,
    LaunchConfig,
    ProtectionConfig
} from "../src/libraries/TopBlastTypes.sol";

contract TopBlastCurveTradingTest is Test {
    address private constant CREATOR = address(0xC0FFEE);
    address private constant BUYER = address(0xB0B);
    address private constant RECIPIENT = address(0xCAFE);
    address private constant SELL_RECIPIENT = address(0xD00D);

    TopBlastCurve private curve;
    TopBlastFeeVault private vault;
    TopBlastToken private token;

    function setUp() external {
        _deployCurve(500);
        vm.deal(BUYER, 10 ether);
        vm.roll(block.number + 1);
    }

    function testBuyToDeliversTokensAndAttributesFees() external {
        vm.prank(BUYER);
        uint256 tokensOut =
            curve.buyTo{ value: 0.01 ether }(RECIPIENT, 1, block.timestamp + 1 minutes);

        assertEq(token.balanceOf(RECIPIENT), tokensOut);
        assertEq(vault.treasuryBalance() + vault.buybackBalance(), 0.0001 ether);
        assertEq(vault.creatorBalance(CREATOR), 0.0005 ether);
    }

    function testBuyToRefundsThresholdExcessToRecipient() external {
        uint256 recipientBefore = RECIPIENT.balance;

        vm.prank(BUYER);
        curve.buyTo{ value: 1 ether }(RECIPIENT, 1, block.timestamp + 1 minutes);

        assertTrue(curve.thresholdReached());
        assertEq(curve.nativeRaised(), 0.62 ether);
        assertGt(RECIPIENT.balance, recipientBefore);
        assertEq(BUYER.balance, 9 ether);
    }

    function testSellToPullsFromSenderAndPaysRecipient() external {
        vm.prank(BUYER);
        uint256 purchased = curve.buy{ value: 0.05 ether }(1, block.timestamp + 1 minutes);

        vm.startPrank(BUYER);
        token.approve(address(curve), purchased);
        uint256 nativeOut =
            curve.sellTo(purchased / 2, 1, block.timestamp + 1 minutes, payable(SELL_RECIPIENT));
        vm.stopPrank();

        assertEq(SELL_RECIPIENT.balance, nativeOut);
        assertEq(token.balanceOf(address(curve)), 1_000_000_000 ether - purchased / 2);
    }

    function testTradeDeadlineIsEnforced() external {
        vm.warp(block.timestamp + 2 minutes);
        vm.prank(BUYER);
        vm.expectRevert(TopBlastCurve.Expired.selector);
        curve.buy{ value: 0.01 ether }(1, block.timestamp - 1);
    }

    function testOnlyCreatorCanBuyInLaunchBlock() external {
        _deployCurve(0);

        vm.prank(BUYER);
        vm.expectRevert(TopBlastCurve.Unauthorized.selector);
        curve.buy{ value: 0.01 ether }(1, block.timestamp + 1 minutes);

        vm.deal(CREATOR, 1 ether);
        vm.prank(CREATOR);
        assertGt(curve.buy{ value: 0.01 ether }(1, block.timestamp + 1 minutes), 0);
    }

    function _deployCurve(uint16 creatorFeeBps) private {
        TopBlastFeeVault vaultImplementation = new TopBlastFeeVault();
        bytes memory vaultData =
            abi.encodeCall(vaultImplementation.initialize, (address(this), address(0xA11CE)));
        vault = TopBlastFeeVault(
            payable(address(new ERC1967Proxy(address(vaultImplementation), vaultData)))
        );

        TopBlastCurve curveImplementation = new TopBlastCurve();
        bytes memory curveData = abi.encodeCall(
            curveImplementation.initialize,
            (
                address(this),
                CREATOR,
                address(0),
                CREATOR,
                address(vault),
                creatorFeeBps,
                _config(),
                FeeDestination({ kind: FeeDestinationType.Wallet, buybackBps: 0 }),
                ProtectionConfig({
                    policyId: bytes32(0),
                    windowSeconds: 0,
                    maxBuyBpsPerTransaction: 0,
                    maxBuyBpsPerAddress: 0
                })
            )
        );
        curve = TopBlastCurve(
            payable(address(new ERC1967Proxy(address(curveImplementation), curveData)))
        );

        token = new TopBlastToken(
            "Topblast Test",
            "TBLAST",
            "ipfs://test",
            bytes32(uint256(1)),
            bytes32(uint256(2)),
            address(curve)
        );
        curve.initializeToken(address(token));
        vault.setDepositor(address(curve), true);
    }

    function _config() private pure returns (LaunchConfig memory) {
        return LaunchConfig({
            graduationThresholdNative: 0.62 ether,
            virtualNativeReserve: 0.248 ether,
            virtualTokenReserve: 1_000_000_000 ether,
            sniperTaxStartBps: 0,
            sniperTaxDecaySeconds: 0,
            maxWalletBps: 0,
            maxWalletWindowSeconds: 0,
            launchFeeNative: 0
        });
    }
}
