// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { ITopBlastTokenDeployer } from "./interfaces/ITopBlastTokenDeployer.sol";
import { TopBlastToken } from "./TopBlastToken.sol";

/// @notice Deploys plain Topblast tokens with deterministic CREATE2 addresses.
contract TopBlastTokenDeployer is ITopBlastTokenDeployer {
    address public immutable binder;
    address public factory;

    error AlreadyBound();
    error InvalidAddress();
    error Unauthorized();

    constructor(address binder_) {
        if (binder_ == address(0)) revert InvalidAddress();
        binder = binder_;
    }

    /// @notice Permanently binds the deployer to one launch factory.
    function bindFactory(address factory_) external {
        if (msg.sender != binder) revert Unauthorized();
        if (factory != address(0)) revert AlreadyBound();
        if (factory_ == address(0)) revert InvalidAddress();

        factory = factory_;
        emit FactoryBound(factory_);
    }

    /// @notice Deploys a new non-upgradeable token for a curve.
    function deploy(
        bytes32 salt,
        string calldata name,
        string calldata symbol,
        string calldata metadataURI,
        bytes32 imageHash,
        address curve
    ) external returns (address token) {
        if (msg.sender != factory || curve == address(0)) revert Unauthorized();

        bytes32 metadataHash = keccak256(bytes(metadataURI));
        token = address(
            new TopBlastToken{ salt: salt }(
                name, symbol, metadataURI, metadataHash, imageHash, curve
            )
        );

        // The deployed token has no callback into this deployer.
        // forge-lint: disable-next-line(reentrancy-events)
        emit TokenDeployed(token, curve, salt, metadataHash, imageHash);
    }

    /// @notice Predicts the CREATE2 address for the complete constructor input.
    function predictTokenAddress(
        bytes32 salt,
        string calldata name,
        string calldata symbol,
        string calldata metadataURI,
        bytes32 imageHash,
        address curve
    ) external view returns (address) {
        bytes32 metadataHash = keccak256(bytes(metadataURI));
        bytes32 initCodeHash = keccak256(
            bytes.concat(
                type(TopBlastToken).creationCode,
                abi.encode(name, symbol, metadataURI, metadataHash, imageHash, curve)
            )
        );

        return address(
            uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), this, salt, initCodeHash))))
        );
    }
}
