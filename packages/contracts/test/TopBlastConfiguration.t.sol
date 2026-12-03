// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";

import { TopBlastChainConfig } from "../src/TopBlastChainConfig.sol";
import { TopBlastIdentityRegistry } from "../src/TopBlastIdentityRegistry.sol";
import { TopBlastProtectionPolicyRegistry } from "../src/TopBlastProtectionPolicyRegistry.sol";
import { TopBlastQuoteRegistry } from "../src/TopBlastQuoteRegistry.sol";
import { LaunchConfig } from "../src/libraries/TopBlastTypes.sol";

contract TopBlastConfigurationTest is Test {
    address private constant OWNER = address(0xA11CE);
    address private constant NEXT_OWNER = address(0xB0B);
    address private constant TREASURY = address(0xCAFE);

    TopBlastChainConfig private chainConfig;
    TopBlastIdentityRegistry private identities;
    TopBlastProtectionPolicyRegistry private protections;
    TopBlastQuoteRegistry private quotes;

    function setUp() external {
        chainConfig = new TopBlastChainConfig(OWNER, TREASURY, _mainnetConfig());
        identities = new TopBlastIdentityRegistry(OWNER);
        protections = new TopBlastProtectionPolicyRegistry(OWNER);
        quotes = new TopBlastQuoteRegistry(OWNER);
    }

    function testStoresRobinhoodMainnetGraduationCalibration() external view {
        LaunchConfig memory config = chainConfig.launchConfig();

        assertEq(config.graduationThresholdNative, 0.62 ether);
        assertEq(config.virtualNativeReserve, 0.248 ether);
        assertEq(config.virtualTokenReserve, 1_000_000_000 ether);
    }

    function testRejectsInvalidLaunchConfiguration() external {
        LaunchConfig memory config = _mainnetConfig();
        config.virtualNativeReserve = config.graduationThresholdNative;

        vm.prank(OWNER);
        vm.expectRevert(TopBlastChainConfig.InvalidLaunchConfig.selector);
        chainConfig.setLaunchConfig(config);
    }

    function testRegistriesAreOwnerControlled() external {
        vm.expectRevert();
        quotes.setQuote(address(0), true);

        vm.prank(OWNER);
        quotes.setQuote(address(0), true);
        assertTrue(quotes.isSupported(address(0)));

        bytes32 policyId = keccak256("TOPBLAST_DEFAULT_PROTECTION");
        vm.prank(OWNER);
        protections.setPolicy(
            policyId,
            TopBlastProtectionPolicyRegistry.PolicyRecord({
                windowSeconds: 60,
                initialTaxBps: 9900,
                maxBuyBpsPerTransaction: 100,
                maxBuyBpsPerAddress: 200,
                enabled: true
            })
        );

        (uint32 windowSeconds,,,, bool enabled) = protections.policies(policyId);
        assertEq(windowSeconds, 60);
        assertTrue(enabled);
    }

    function testIdentityAttestationsCanExpireAndBeRevoked() external {
        vm.prank(OWNER);
        identities.setAttestation(address(this), keccak256("verified"), 100);

        vm.warp(100);
        assertTrue(identities.hasValidAttestation(address(this)));

        vm.warp(101);
        assertFalse(identities.hasValidAttestation(address(this)));

        vm.prank(OWNER);
        identities.revokeAttestation(address(this));
        (bytes32 id, uint64 expiresAt) = identities.attestations(address(this));
        assertEq(id, bytes32(0));
        assertEq(expiresAt, 0);
    }

    function testTwoStepOwnershipRequiresAcceptance() external {
        vm.prank(OWNER);
        chainConfig.transferOwnership(NEXT_OWNER);

        assertEq(chainConfig.owner(), OWNER);
        assertEq(chainConfig.pendingOwner(), NEXT_OWNER);

        vm.prank(NEXT_OWNER);
        chainConfig.acceptOwnership();
        assertEq(chainConfig.owner(), NEXT_OWNER);
    }

    function testAttesterWritesAttestationsAndOnlyOwnerChoosesIt() external {
        address attester = address(0xA77E);

        vm.prank(attester);
        vm.expectRevert(TopBlastIdentityRegistry.NotAttester.selector);
        identities.setAttestation(address(this), keccak256("x:1"), 0);

        vm.prank(attester);
        vm.expectRevert();
        identities.setAttester(attester);

        vm.prank(OWNER);
        identities.setAttester(attester);
        assertEq(identities.attester(), attester);

        vm.prank(attester);
        identities.setAttestation(address(this), keccak256("x:1"), 0);
        assertTrue(identities.hasValidAttestation(address(this)));

        vm.prank(attester);
        identities.revokeAttestation(address(this));
        assertFalse(identities.hasValidAttestation(address(this)));

        vm.prank(OWNER);
        identities.setAttester(address(0));
        vm.prank(attester);
        vm.expectRevert(TopBlastIdentityRegistry.NotAttester.selector);
        identities.setAttestation(address(this), keccak256("x:1"), 0);
    }

    function _mainnetConfig() private pure returns (LaunchConfig memory) {
        return LaunchConfig({
            graduationThresholdNative: 0.62 ether,
            virtualNativeReserve: 0.248 ether,
            virtualTokenReserve: 1_000_000_000 ether,
            sniperTaxStartBps: 9900,
            sniperTaxDecaySeconds: 60,
            maxWalletBps: 100,
            maxWalletWindowSeconds: 60,
            launchFeeNative: 0
        });
    }
}
