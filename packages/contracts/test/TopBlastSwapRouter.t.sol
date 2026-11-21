// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";
import { ERC1967Proxy } from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";

import { TopBlastCurve } from "../src/TopBlastCurve.sol";
import { TopBlastFeeVault } from "../src/TopBlastFeeVault.sol";
import { TopBlastSwapRouter } from "../src/TopBlastSwapRouter.sol";
import { TopBlastToken } from "../src/TopBlastToken.sol";
import {
    FeeDestination,
    FeeDestinationType,
    LaunchConfig,
    ProtectionConfig
} from "../src/libraries/TopBlastTypes.sol";

contract MockSwapRouterFactory {
    mapping(address token => address curve) public curveForToken;

    function register(address token, address curve) external {
        curveForToken[token] = curve;
    }
}

contract TopBlastSwapRouterTest is Test {
    address private constant CREATOR = address(0xC0FFEE);
    address private constant TRADER = address(0xB0B);
    address private constant RECIPIENT = address(0xCAFE);

    TopBlastCurve private curve;
    TopBlastSwapRouter private router;
    TopBlastToken private token;

    function setUp() external {
        MockSwapRouterFactory factory = new MockSwapRouterFactory();
        TopBlastFeeVault vault = _deployVault();
        curve = _deployCurve(address(factory), address(vault));
        token = new TopBlastToken(
            "Topblast Test",
            "TBLAST",
            "ipfs://test",
            bytes32(uint256(1)),
            bytes32(uint256(2)),
            address(curve)
        );
        vm.prank(address(factory));
        curve.initializeToken(address(token));
        vault.setDepositor(address(curve), true);
        factory.register(address(token), address(curve));
        router = new TopBlastSwapRouter(address(factory));

        vm.deal(TRADER, 2 ether);
        vm.roll(block.number + 1);
    }

    function testRoutesBuyToExplicitRecipient() external {
        vm.prank(TRADER);
        uint256 tokensOut = router.buy{ value: 0.01 ether }(
            address(token), RECIPIENT, 1, block.timestamp + 1 minutes
        );

        assertEq(token.balanceOf(RECIPIENT), tokensOut);
        assertEq(token.balanceOf(TRADER), 0);
    }

    function testRoutesSellAndClearsCurveApproval() external {
        vm.prank(TRADER);
        uint256 purchased = router.buy{ value: 0.05 ether }(
            address(token), TRADER, 1, block.timestamp + 1 minutes
        );

        vm.startPrank(TRADER);
        token.approve(address(router), purchased);
        uint256 nativeOut = router.sell(
            address(token), purchased / 2, 1, block.timestamp + 1 minutes, payable(RECIPIENT)
        );
        vm.stopPrank();

        assertEq(RECIPIENT.balance, nativeOut);
        assertEq(token.allowance(address(router), address(curve)), 0);
        assertEq(token.balanceOf(address(router)), 0);
    }

    function testRevertsAtGraduationThreshold() external {
        vm.prank(TRADER);
        curve.buy{ value: 1 ether }(1, block.timestamp + 1 minutes);

        vm.prank(TRADER);
        vm.expectRevert(TopBlastSwapRouter.PostGraduationRouteUnavailable.selector);
        router.buy{ value: 0.01 ether }(address(token), TRADER, 1, block.timestamp + 1 minutes);
    }

    function _deployVault() private returns (TopBlastFeeVault deployed) {
        TopBlastFeeVault implementation = new TopBlastFeeVault();
        bytes memory data =
            abi.encodeCall(implementation.initialize, (address(this), address(0xA11CE)));
        deployed =
            TopBlastFeeVault(payable(address(new ERC1967Proxy(address(implementation), data))));
    }

    function _deployCurve(address factory, address vault) private returns (TopBlastCurve deployed) {
        TopBlastCurve implementation = new TopBlastCurve();
        bytes memory data = abi.encodeCall(
            implementation.initialize,
            (
                factory,
                CREATOR,
                address(0),
                CREATOR,
                vault,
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
