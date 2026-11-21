// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Math } from "@openzeppelin/contracts/utils/math/Math.sol";

/// @notice Pure constant-product math for Topblast virtual-reserve curves.
library TopBlastCurveMath {
    error InvalidCurveParameters();
    error InvalidCurveState();

    function tokensSold(uint256 virtualNative, uint256 virtualTokens, uint256 nativeRaised)
        internal
        pure
        returns (uint256)
    {
        if (virtualNative == 0 || virtualTokens == 0) revert InvalidCurveParameters();

        uint256 tokensRemaining =
            Math.mulDiv(virtualNative, virtualTokens, virtualNative + nativeRaised);
        return virtualTokens - tokensRemaining;
    }

    function quoteBuy(
        uint256 virtualNative,
        uint256 virtualTokens,
        uint256 nativeRaised,
        uint256 netNativeIn
    ) internal pure returns (uint256) {
        if (netNativeIn == 0) return 0;

        uint256 soldBefore = tokensSold(virtualNative, virtualTokens, nativeRaised);
        uint256 soldAfter = tokensSold(virtualNative, virtualTokens, nativeRaised + netNativeIn);
        return soldAfter - soldBefore;
    }

    function quoteSell(
        uint256 virtualNative,
        uint256 virtualTokens,
        uint256 nativeRaised,
        uint256 tokensIn
    ) internal pure returns (uint256) {
        if (tokensIn == 0) return 0;

        uint256 soldBefore = tokensSold(virtualNative, virtualTokens, nativeRaised);
        if (tokensIn > soldBefore) revert InvalidCurveState();

        uint256 tokensRemainingAfter = virtualTokens - (soldBefore - tokensIn);
        uint256 nativeReserveAfter = Math.mulDiv(virtualNative, virtualTokens, tokensRemainingAfter);
        if (nativeReserveAfter < virtualNative) revert InvalidCurveState();

        uint256 raisedAfter = nativeReserveAfter - virtualNative;
        if (raisedAfter > nativeRaised) revert InvalidCurveState();

        return nativeRaised - raisedAfter;
    }

    function marginalPriceWad(uint256 virtualNative, uint256 virtualTokens, uint256 nativeRaised)
        internal
        pure
        returns (uint256)
    {
        if (virtualNative == 0 || virtualTokens == 0) revert InvalidCurveParameters();

        uint256 currentNativeReserve = virtualNative + nativeRaised;
        return Math.mulDiv(
            currentNativeReserve, currentNativeReserve * 1e18, virtualNative * virtualTokens
        );
    }
}
