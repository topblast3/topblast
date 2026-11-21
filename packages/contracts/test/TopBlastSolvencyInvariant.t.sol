// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { StdInvariant } from "forge-std/StdInvariant.sol";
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

contract TopBlastSolvencyHandler {
    TopBlastCurve public immutable curve;
    TopBlastToken public immutable token;

    constructor(TopBlastCurve curve_, TopBlastToken token_) {
        curve = curve_;
        token = token_;
    }

    function buy(uint256 seed) external {
        if (curve.thresholdReached()) return;
        uint256 amount = 0.000_001 ether + (seed % 0.025 ether);
        if (address(this).balance < amount) return;

        try curve.buy{ value: amount }(1, block.timestamp) { } catch { }
    }

    function sell(uint256 seed) external {
        if (curve.thresholdReached()) return;
        uint256 balance = token.balanceOf(address(this));
        if (balance == 0) return;

        uint256 amount = 1 + (seed % balance);
        token.approve(address(curve), amount);
        try curve.sell(amount, 1, block.timestamp) { } catch { }
        token.approve(address(curve), 0);
    }

    receive() external payable { }
}

contract TopBlastSolvencyInvariantTest is StdInvariant, Test {
    uint256 private constant TOTAL_SUPPLY = 1_000_000_000 ether;
    uint256 private constant THRESHOLD = 0.62 ether;

    TopBlastCurve private curve;
    TopBlastFeeVault private vault;
    TopBlastToken private token;
    TopBlastSolvencyHandler private handler;

    function setUp() external {
        vault = _deployVault();
        curve = _deployCurve();
        token = new TopBlastToken(
            "Topblast Invariant",
            "TBLAST",
            "ipfs://invariant",
            bytes32(uint256(1)),
            bytes32(uint256(2)),
            address(curve)
        );
        curve.initializeToken(address(token));
        vault.setDepositor(address(curve), true);

        handler = new TopBlastSolvencyHandler(curve, token);
        vm.deal(address(handler), 10 ether);
        vm.roll(block.number + 1);
        targetContract(address(handler));
    }

    function invariantCurveNativeBalanceCoversRecordedReserve() external view {
        assertGe(address(curve).balance, curve.nativeRaised());
        assertLe(curve.nativeRaised(), THRESHOLD);
    }

    function invariantVaultLiabilitiesAreFullyBacked() external view {
        assertGe(address(vault).balance, vault.accountedBalance());
    }

    function invariantTokenSupplyRemainsFixedAndAccountedFor() external view {
        assertEq(token.totalSupply(), TOTAL_SUPPLY);
        assertEq(token.balanceOf(address(curve)) + token.balanceOf(address(handler)), TOTAL_SUPPLY);
    }

    function _deployVault() private returns (TopBlastFeeVault deployed) {
        TopBlastFeeVault implementation = new TopBlastFeeVault();
        bytes memory data =
            abi.encodeCall(implementation.initialize, (address(this), address(0xA11CE)));
        deployed =
            TopBlastFeeVault(payable(address(new ERC1967Proxy(address(implementation), data))));
    }

    function _deployCurve() private returns (TopBlastCurve deployed) {
        TopBlastCurve implementation = new TopBlastCurve();
        bytes memory data = abi.encodeCall(
            implementation.initialize,
            (
                address(this),
                address(0xC0FFEE),
                address(0),
                address(0xC0FFEE),
                address(vault),
                500,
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
        deployed = TopBlastCurve(payable(address(new ERC1967Proxy(address(implementation), data))));
    }

    function _config() private pure returns (LaunchConfig memory) {
        return LaunchConfig({
            graduationThresholdNative: THRESHOLD,
            virtualNativeReserve: 0.248 ether,
            virtualTokenReserve: TOTAL_SUPPLY,
            sniperTaxStartBps: 0,
            sniperTaxDecaySeconds: 0,
            maxWalletBps: 0,
            maxWalletWindowSeconds: 0,
            launchFeeNative: 0
        });
    }
}
