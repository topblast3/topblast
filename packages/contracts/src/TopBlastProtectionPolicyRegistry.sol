// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Registry of launch-protection policies approved for new curves.
contract TopBlastProtectionPolicyRegistry is Ownable2Step {
    error InvalidPolicy();

    event ActivePolicyUpdated(bytes32 indexed policyId);
    event PolicyUpdated(bytes32 indexed policyId, bool enabled);

    struct PolicyRecord {
        uint32 windowSeconds;
        uint16 initialTaxBps;
        uint16 maxBuyBpsPerTransaction;
        uint16 maxBuyBpsPerAddress;
        bool enabled;
    }

    mapping(bytes32 policyId => PolicyRecord record) public policies;
    bytes32 public activePolicyId;

    constructor(address initialOwner) Ownable(initialOwner) { }

    function setPolicy(bytes32 policyId, PolicyRecord calldata policy) external onlyOwner {
        if (
            policyId == bytes32(0) || policy.windowSeconds == 0 || policy.initialTaxBps > 10_000
                || policy.maxBuyBpsPerTransaction == 0
                || policy.maxBuyBpsPerTransaction > policy.maxBuyBpsPerAddress
                || policy.maxBuyBpsPerAddress > 10_000
        ) revert InvalidPolicy();

        policies[policyId] = policy;
        emit PolicyUpdated(policyId, policy.enabled);
    }

    function setActivePolicy(bytes32 policyId) external onlyOwner {
        if (policyId != bytes32(0) && !policies[policyId].enabled) revert InvalidPolicy();

        activePolicyId = policyId;
        emit ActivePolicyUpdated(policyId);
    }
}
