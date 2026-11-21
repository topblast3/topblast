// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Math } from "@openzeppelin/contracts/utils/math/Math.sol";

/// @notice Currency ordering and initial-price math for v4 graduation.
library TopBlastGraduationMath {
    error InvalidReserves();
    error PriceOutOfRange();

    uint256 private constant Q128 = 1 << 128;
    uint256 private constant Q32 = 1 << 32;

    function orderCurrencies(address token, address quote)
        internal
        pure
        returns (address currency0, address currency1)
    {
        if (token == quote) revert InvalidReserves();
        return token < quote ? (token, quote) : (quote, token);
    }

    function sqrtPriceX96(address token, address quote, uint256 tokenReserve, uint256 quoteReserve)
        internal
        pure
        returns (uint160)
    {
        if (tokenReserve == 0 || quoteReserve == 0) revert InvalidReserves();

        (address currency0,) = orderCurrencies(token, quote);
        uint256 amount0 = currency0 == token ? tokenReserve : quoteReserve;
        uint256 amount1 = currency0 == token ? quoteReserve : tokenReserve;
        if (amount1 / amount0 > type(uint128).max) revert PriceOutOfRange();

        uint256 ratioX128 = Math.mulDiv(amount1, Q128, amount0);
        uint256 result = Math.sqrt(ratioX128) * Q32;
        if (result == 0 || result > type(uint160).max) revert PriceOutOfRange();

        return uint160(result);
    }
}
