// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

import { TopBlastConstants } from "./libraries/TopBlastConstants.sol";

/// @notice Plain, fixed-supply ERC-20 issued by the Topblast launch factory.
/// @dev The contract has no owner, upgrade path, additional minting, tax, blacklist, or pause.
contract TopBlastToken is ERC20 {
    string public metadataURI;
    bytes32 public immutable metadataHash;
    bytes32 public immutable imageHash;

    error InvalidCurve();

    constructor(
        string memory name_,
        string memory symbol_,
        string memory metadataURI_,
        bytes32 metadataHash_,
        bytes32 imageHash_,
        address curve_
    ) ERC20(name_, symbol_) {
        if (curve_ == address(0)) revert InvalidCurve();

        metadataURI = metadataURI_;
        metadataHash = metadataHash_;
        imageHash = imageHash_;

        _mint(curve_, TopBlastConstants.TOTAL_SUPPLY);
    }

    /// @notice Returns the canonical metadata URI.
    function tokenURI() external view returns (string memory) {
        return metadataURI;
    }

    /// @notice Returns the Topblast metadata schema version.
    function metadataVersion() external pure returns (uint256) {
        return 2;
    }
}
