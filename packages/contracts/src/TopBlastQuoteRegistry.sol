// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Allowlist of quote currencies accepted by Topblast launches.
contract TopBlastQuoteRegistry is Ownable2Step {
    error QuoteAlreadyConfigured();

    event QuoteSupportUpdated(address indexed quote, bool supported);

    mapping(address quote => bool supported) public isSupported;

    constructor(address initialOwner) Ownable(initialOwner) { }

    function setQuote(address quote, bool supported) external onlyOwner {
        if (isSupported[quote] == supported) revert QuoteAlreadyConfigured();

        isSupported[quote] = supported;
        emit QuoteSupportUpdated(quote, supported);
    }
}
