// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface ITopBlastGraduationAdapter {
    function graduate(address token, address quote, uint256 quoteAmount, uint256 tokenAmount)
        external
        payable
        returns (address pool, uint256 quoteUsed, uint256 tokenUsed);
}
