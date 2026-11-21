// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { ERC1967Proxy } from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import { UpgradeableBeacon } from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";

import { TopBlastChainConfig } from "../src/TopBlastChainConfig.sol";
import { TopBlastCurve } from "../src/TopBlastCurve.sol";
import { TopBlastCurveDeployer } from "../src/TopBlastCurveDeployer.sol";
import { TopBlastFeeVault } from "../src/TopBlastFeeVault.sol";
import { TopBlastLaunchFactory } from "../src/TopBlastLaunchFactory.sol";
import { TopBlastProtectionPolicyRegistry } from "../src/TopBlastProtectionPolicyRegistry.sol";
import { TopBlastQuoteRegistry } from "../src/TopBlastQuoteRegistry.sol";
import { TopBlastToken } from "../src/TopBlastToken.sol";
import { TopBlastTokenDeployer } from "../src/TopBlastTokenDeployer.sol";
import { TopBlastSwapRouter } from "../src/TopBlastSwapRouter.sol";
import {
    FeeDestination,
    FeeDestinationType,
    LaunchConfig,
    LaunchParams
} from "../src/libraries/TopBlastTypes.sol";

contract MockFactoryAdapterWiring {
    address public immutable factory;

    constructor(address factory_) {
        factory = factory_;
    }
}

contract MockFactoryHookWiring {
    address public immutable factory;
    address public immutable feeVault;

    constructor(address factory_, address feeVault_) {
        factory = factory_;
        feeVault = feeVault_;
    }
}

contract TopBlastLaunchFactoryTest is Test {
    address private constant CREATOR = address(0xC0FFEE);
    address private constant TREASURY = address(0xA11CE);

    TopBlastLaunchFactory private factory;
    TopBlastFeeVault private vault;

    function setUp() external {
        TopBlastChainConfig config =
            new TopBlastChainConfig(address(this), TREASURY, _launchConfig());
        TopBlastQuoteRegistry quotes = new TopBlastQuoteRegistry(address(this));
        quotes.setQuote(address(0), true);
        TopBlastProtectionPolicyRegistry protections =
            new TopBlastProtectionPolicyRegistry(address(this));

        vault = _deployVault();
        TopBlastTokenDeployer tokenDeployer = new TopBlastTokenDeployer(address(this));
        TopBlastCurveDeployer curveDeployer = _deployCurveDeployer();
        factory = _deployFactory(config, quotes, protections, vault, tokenDeployer, curveDeployer);

        tokenDeployer.bindFactory(address(factory));
        curveDeployer.bindFactory(address(factory));
        vault.setFactory(address(factory));
        MockFactoryAdapterWiring adapter = new MockFactoryAdapterWiring(address(factory));
        MockFactoryHookWiring hook = new MockFactoryHookWiring(address(factory), address(vault));
        TopBlastSwapRouter router = new TopBlastSwapRouter(address(factory));
        factory.setGraduationAdapter(address(adapter));
        factory.setSwapRouter(address(router));
        vault.setHook(address(hook));
        factory.activate();
        vm.deal(CREATOR, 2 ether);
    }

    function testLaunchCreatesPlainTokenAndUpgradeableCurve() external {
        vm.prank(CREATOR);
        (address tokenAddress, address curveAddress) =
            factory.launch(_params(0), bytes32(uint256(2)), keccak256("first"));

        TopBlastToken token = TopBlastToken(tokenAddress);
        assertEq(factory.curveForToken(tokenAddress), curveAddress);
        assertEq(factory.tokenForCurve(curveAddress), tokenAddress);
        assertTrue(factory.isCurve(curveAddress));
        assertEq(token.totalSupply(), 1_000_000_000 ether);
        assertEq(token.balanceOf(curveAddress), token.totalSupply());
        assertEq(TopBlastCurve(payable(curveAddress)).creator(), CREATOR);
        assertTrue(vault.isDepositor(curveAddress));
    }

    function testOpeningBuyIsAtomicWithLaunch() external {
        vm.prank(CREATOR);
        (address tokenAddress, address curveAddress) = factory.launch{ value: 0.01 ether }(
            _params(0.01 ether), bytes32(uint256(3)), keccak256("opening-buy")
        );

        assertGt(TopBlastToken(tokenAddress).balanceOf(CREATOR), 0);
        assertGt(TopBlastCurve(payable(curveAddress)).nativeRaised(), 0);
    }

    function testRejectsUnsupportedQuote() external {
        LaunchParams memory params = _params(0);
        params.quote = address(0xBAD);

        vm.prank(CREATOR);
        vm.expectRevert(TopBlastLaunchFactory.UnsupportedQuote.selector);
        factory.launch(params, bytes32(uint256(4)), keccak256("unsupported"));
    }

    function testActivationProvesAllRequiredWiring() external view {
        assertTrue(factory.active());
        assertEq(factory.wiringStatus(), factory.REQUIRED_WIRING());
    }

    function _deployVault() private returns (TopBlastFeeVault deployed) {
        TopBlastFeeVault implementation = new TopBlastFeeVault();
        bytes memory data = abi.encodeCall(implementation.initialize, (address(this), TREASURY));
        deployed =
            TopBlastFeeVault(payable(address(new ERC1967Proxy(address(implementation), data))));
    }

    function _deployCurveDeployer() private returns (TopBlastCurveDeployer) {
        TopBlastCurve implementation = new TopBlastCurve();
        UpgradeableBeacon beacon = new UpgradeableBeacon(address(implementation), address(this));
        return new TopBlastCurveDeployer(address(this), address(beacon));
    }

    function _deployFactory(
        TopBlastChainConfig config,
        TopBlastQuoteRegistry quotes,
        TopBlastProtectionPolicyRegistry protections,
        TopBlastFeeVault feeVault,
        TopBlastTokenDeployer tokenDeployer,
        TopBlastCurveDeployer curveDeployer
    ) private returns (TopBlastLaunchFactory deployed) {
        TopBlastLaunchFactory implementation = new TopBlastLaunchFactory();
        bytes memory data = abi.encodeCall(
            implementation.initialize,
            (
                address(this),
                address(config),
                address(quotes),
                address(protections),
                address(feeVault),
                address(tokenDeployer),
                address(curveDeployer)
            )
        );
        deployed = TopBlastLaunchFactory(
            payable(address(new ERC1967Proxy(address(implementation), data)))
        );
    }

    function _params(uint256 openingBuy) private pure returns (LaunchParams memory) {
        return LaunchParams({
            name: "Topblast Test",
            symbol: "TBLAST",
            metadataURI: "ipfs://topblast-test",
            quote: address(0),
            feeRecipient: CREATOR,
            creatorFeeBps: 500,
            feeDestination: FeeDestination({ kind: FeeDestinationType.Wallet, buybackBps: 0 }),
            openingBuyNative: openingBuy,
            openingBuyMinTokens: openingBuy == 0 ? 0 : 1
        });
    }

    function _launchConfig() private pure returns (LaunchConfig memory) {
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
