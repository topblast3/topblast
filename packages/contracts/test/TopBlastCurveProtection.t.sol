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

contract TopBlastCurveProtectionTest is Test {
    address private constant CREATOR = address(0xC0FFEE);
    address private constant BUYER = address(0xB0B);
    address private constant RECIPIENT = address(0xCAFE);

    TopBlastCurve private curve;
    TopBlastFeeVault private vault;

    function setUp() external {
        TopBlastFeeVault vaultImplementation = new TopBlastFeeVault();
        bytes memory vaultData =
            abi.encodeCall(vaultImplementation.initialize, (address(this), address(0xA11CE)));
        vault = TopBlastFeeVault(
            payable(address(new ERC1967Proxy(address(vaultImplementation), vaultData)))
        );

        _deployCurve();
        vm.deal(BUYER, 10 ether);
        vm.roll(block.number + 1);
    }

    function testProtectionTaxDecaysLinearly() external {
        assertEq(curve.protectionTaxBps(), 9000);

        vm.warp(block.timestamp + 30 seconds);
        assertEq(curve.protectionTaxBps(), 4500);

        vm.warp(block.timestamp + 30 seconds);
        assertEq(curve.protectionTaxBps(), 0);
    }

    function testBuyToTracksLimitsAgainstRecipient() external {
        vm.prank(BUYER);
        curve.buyTo{ value: 0.000_02 ether }(RECIPIENT, 1, block.timestamp + 1 minutes);

        assertGt(curve.purchasedDuringProtection(RECIPIENT), 0);
        assertEq(curve.purchasedDuringProtection(BUYER), 0);
    }

    function testProtectionTaxIsAccountedSeparately() external {
        vm.prank(BUYER);
        curve.buyTo{ value: 0.001 ether }(RECIPIENT, 1, block.timestamp + 1 minutes);

        assertGt(vault.protectionBalance(), 0);
        assertEq(vault.protectionBalance(), curve.protectionTaxAccrued());
    }

    function testMaxWalletAppliesToRecipient() external {
        vm.warp(block.timestamp + 1 minutes);
        vm.prank(BUYER);
        vm.expectRevert(TopBlastCurve.MaxWalletExceeded.selector);
        curve.buyTo{ value: 0.01 ether }(RECIPIENT, 1, block.timestamp + 1 minutes);
    }

    function _deployCurve() private {
        TopBlastCurve implementation = new TopBlastCurve();
        bytes memory data = abi.encodeCall(
            implementation.initialize,
            (
                address(this),
                CREATOR,
                address(0),
                CREATOR,
                address(vault),
                0,
                _config(),
                FeeDestination({ kind: FeeDestinationType.Wallet, buybackBps: 0 }),
                ProtectionConfig({
                    policyId: keccak256("TOPBLAST_DEFAULT_PROTECTION"),
                    windowSeconds: 60,
                    maxBuyBpsPerTransaction: 100,
                    maxBuyBpsPerAddress: 200
                })
            )
        );
        curve = TopBlastCurve(payable(address(new ERC1967Proxy(address(implementation), data))));

        TopBlastToken token = new TopBlastToken(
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
            sniperTaxStartBps: 9000,
            sniperTaxDecaySeconds: 60,
            maxWalletBps: 100,
            maxWalletWindowSeconds: 120,
            launchFeeNative: 0
        });
    }
}
