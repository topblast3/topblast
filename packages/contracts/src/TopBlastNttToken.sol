// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import { ERC20Burnable } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";

/// @notice Topblast token for NTT Mode (Wormhole Native Token Transfers, burning mode).
/// @dev Same address on Robinhood Chain and Elysium (CREATE3 via CreateX). On the home chain the
/// full supply is minted to the bonding curve at construction; on the spoke chain the supply
/// starts at 0. Only the minter can create tokens, and the minter can be set exactly once, by the
/// Topblast NTT token deployer, to the token's NttManager. Until then no token can ever be minted,
/// so nothing can be bridged while the token is on its bonding curve. No owner, tax, blacklist,
/// pause or upgrade path.
contract TopBlastNttToken is ERC20, ERC20Burnable {
    string public metadataURI;
    bytes32 public immutable metadataHash;
    bytes32 public immutable imageHash;
    /// @notice The Topblast NTT token deployer; the only account that can set the minter.
    address public immutable admin;
    /// @notice The token's NttManager once wired; zero before that.
    address public minter;

    /// @dev Same signatures as Wormhole's INttToken.
    error CallerNotMinter(address caller);
    error InvalidMinterZeroAddress();
    error InvalidAdmin();
    error Unauthorized();
    error MinterAlreadySet();

    /// @dev Same topic as Wormhole's INttToken.NewMinter.
    event NewMinter(address previousMinter, address newMinter);

    constructor(
        string memory name_,
        string memory symbol_,
        string memory metadataURI_,
        bytes32 metadataHash_,
        bytes32 imageHash_,
        address admin_,
        address initialHolder,
        uint256 initialSupply
    ) ERC20(name_, symbol_) {
        if (admin_ == address(0)) revert InvalidAdmin();
        metadataURI = metadataURI_;
        metadataHash = metadataHash_;
        imageHash = imageHash_;
        admin = admin_;
        if (initialSupply > 0) _mint(initialHolder, initialSupply);
    }

    /// @notice Mints bridged tokens; only the NttManager can call it.
    function mint(address account, uint256 amount) external {
        if (msg.sender != minter) revert CallerNotMinter(msg.sender);
        _mint(account, amount);
    }

    /// @notice Sets the NttManager as minter. Callable once, by the Topblast NTT token deployer.
    function setMinter(address newMinter) external {
        if (msg.sender != admin) revert Unauthorized();
        if (newMinter == address(0)) revert InvalidMinterZeroAddress();
        if (minter != address(0)) revert MinterAlreadySet();
        minter = newMinter;
        emit NewMinter(address(0), newMinter);
    }

    /// @notice Returns the canonical metadata URI.
    function tokenURI() external view returns (string memory) {
        return metadataURI;
    }

    /// @notice Returns the Topblast metadata schema version.
    function metadataVersion() external pure returns (uint256) {
        return 2;
    }

    /// @notice Marks the token as a Topblast NTT Mode token for indexers and the web app.
    function isNttToken() external pure returns (bool) {
        return true;
    }
}
