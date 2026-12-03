// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Records optional, revocable identity attestations for creator addresses.
/// @dev The owner (the Safe) governs the registry and chooses the attester. The
///      attester (ATTESTER_V2, operated by the backend after X OAuth plus a wallet
///      signature) writes attestations day to day. Either may revoke.
contract TopBlastIdentityRegistry is Ownable2Step {
    error InvalidAttestation();
    error NotAttester();

    event AttestationUpdated(
        address indexed account, bytes32 indexed attestationId, uint64 expiresAt
    );
    event AttesterUpdated(address indexed previousAttester, address indexed newAttester);

    struct Attestation {
        bytes32 id;
        uint64 expiresAt;
    }

    mapping(address account => Attestation attestation) public attestations;
    address public attester;

    constructor(address initialOwner) Ownable(initialOwner) { }

    modifier onlyAttesterOrOwner() {
        if (msg.sender != attester && msg.sender != owner()) revert NotAttester();
        _;
    }

    /// @notice Sets the account allowed to write attestations; zero disables it.
    function setAttester(address newAttester) external onlyOwner {
        emit AttesterUpdated(attester, newAttester);
        attester = newAttester;
    }

    function setAttestation(address account, bytes32 attestationId, uint64 expiresAt)
        external
        onlyAttesterOrOwner
    {
        if (account == address(0) || attestationId == bytes32(0)) {
            revert InvalidAttestation();
        }

        attestations[account] = Attestation({ id: attestationId, expiresAt: expiresAt });
        emit AttestationUpdated(account, attestationId, expiresAt);
    }

    function revokeAttestation(address account) external onlyAttesterOrOwner {
        delete attestations[account];
        emit AttestationUpdated(account, bytes32(0), 0);
    }

    function hasValidAttestation(address account) external view returns (bool) {
        Attestation memory attestation = attestations[account];
        return attestation.id != bytes32(0)
            && (attestation.expiresAt == 0 || attestation.expiresAt >= block.timestamp);
    }
}
