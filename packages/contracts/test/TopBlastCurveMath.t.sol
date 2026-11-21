// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Test } from "forge-std/Test.sol";

import { TopBlastCurveMath } from "../src/libraries/TopBlastCurveMath.sol";

contract TopBlastCurveMathHarness {
    function tokensSold(uint256 virtualNative, uint256 virtualTokens, uint256 nativeRaised)
        external
        pure
        returns (uint256)
    {
        return TopBlastCurveMath.tokensSold(virtualNative, virtualTokens, nativeRaised);
    }

    function quoteBuy(
        uint256 virtualNative,
        uint256 virtualTokens,
        uint256 nativeRaised,
        uint256 netNativeIn
    ) external pure returns (uint256) {
        return TopBlastCurveMath.quoteBuy(virtualNative, virtualTokens, nativeRaised, netNativeIn);
    }

    function quoteSell(
        uint256 virtualNative,
        uint256 virtualTokens,
        uint256 nativeRaised,
        uint256 tokensIn
    ) external pure returns (uint256) {
        return TopBlastCurveMath.quoteSell(virtualNative, virtualTokens, nativeRaised, tokensIn);
    }

    function marginalPriceWad(uint256 virtualNative, uint256 virtualTokens, uint256 nativeRaised)
        external
        pure
        returns (uint256)
    {
        return TopBlastCurveMath.marginalPriceWad(virtualNative, virtualTokens, nativeRaised);
    }
}

contract TopBlastCurveMathTest is Test {
    uint256 private constant VIRTUAL_NATIVE = 0.248 ether;
    uint256 private constant VIRTUAL_TOKENS = 1_000_000_000 ether;
    uint256 private constant THRESHOLD = 0.62 ether;

    TopBlastCurveMathHarness private math;

    function setUp() external {
        math = new TopBlastCurveMathHarness();
    }

    function testCalibrationSellsFiveSeventhsAtThreshold() external view {
        assertApproxEqAbs(
            math.tokensSold(VIRTUAL_NATIVE, VIRTUAL_TOKENS, THRESHOLD), (VIRTUAL_TOKENS * 5) / 7, 1
        );
    }

    function testBuyThenSellReturnsInputWithinRounding() external view {
        uint256 nativeIn = 0.01 ether;
        uint256 tokensOut = math.quoteBuy(VIRTUAL_NATIVE, VIRTUAL_TOKENS, 0, nativeIn);
        uint256 nativeOut = math.quoteSell(VIRTUAL_NATIVE, VIRTUAL_TOKENS, nativeIn, tokensOut);

        assertApproxEqAbs(nativeOut, nativeIn, 1);
    }

    function testFuzzTokensSoldAndPriceAreMonotonic(uint256 first, uint256 second) external view {
        first = bound(first, 0, THRESHOLD);
        second = bound(second, first, THRESHOLD);

        assertLe(
            math.tokensSold(VIRTUAL_NATIVE, VIRTUAL_TOKENS, first),
            math.tokensSold(VIRTUAL_NATIVE, VIRTUAL_TOKENS, second)
        );
        assertLe(
            math.marginalPriceWad(VIRTUAL_NATIVE, VIRTUAL_TOKENS, first),
            math.marginalPriceWad(VIRTUAL_NATIVE, VIRTUAL_TOKENS, second)
        );
    }

    function testFuzzBuyOutputNeverExceedsRemainingSupply(uint256 raised, uint256 amount)
        external
        view
    {
        raised = bound(raised, 0, THRESHOLD);
        amount = bound(amount, 0, THRESHOLD - raised);

        uint256 soldBefore = math.tokensSold(VIRTUAL_NATIVE, VIRTUAL_TOKENS, raised);
        uint256 output = math.quoteBuy(VIRTUAL_NATIVE, VIRTUAL_TOKENS, raised, amount);
        uint256 soldAtThreshold = math.tokensSold(VIRTUAL_NATIVE, VIRTUAL_TOKENS, THRESHOLD);

        assertLe(output, soldAtThreshold - soldBefore);
    }
}
