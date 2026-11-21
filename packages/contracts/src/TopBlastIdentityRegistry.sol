// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Records optional, revocable identity attestations for creator addresses.
contract TopBlastIdentityRegistry is Ownable2Step {
    error InvalidAttestation();

    event AttestationUpdated(
        address indexed account, bytes32 indexed attestationId, uint64 expiresAt
    );

    struct Attestation {
        bytes32 id;
        uint64 expiresAt;
    }

    mapping(address account => Attestation attestation) public attestations;

    constructor(address initialOwner) Ownable(initialOwner) { }

    function setAttestation(address account, bytes32 attestationId, uint64 expiresAt)
        external
        onlyOwner
    {
        if (account == address(0) || attestationId == bytes32(0)) {
            revert InvalidAttestation();
        }

        attestations[account] = Attestation({ id: attestationId, expiresAt: expiresAt });
        emit AttestationUpdated(account, attestationId, expiresAt);
    }

    function revokeAttestation(address account) external onlyOwner {
        delete attestations[account];
        emit AttestationUpdated(account, bytes32(0), 0);
    }

    function hasValidAttestation(address account) external view returns (bool) {
        Attestation memory attestation = attestations[account];
        return attestation.id != bytes32(0)
            && (attestation.expiresAt == 0 || attestation.expiresAt >= block.timestamp);
    }
}
