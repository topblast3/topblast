// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";

import { LaunchConfig } from "./libraries/TopBlastTypes.sol";

/// @notice Stores chain-specific launch economics for the Topblast factory.
contract TopBlastChainConfig is Ownable2Step {
    error InvalidAddress();
    error InvalidLaunchConfig();

    event LaunchConfigUpdated(LaunchConfig config);
    event TreasuryUpdated(address indexed previousTreasury, address indexed newTreasury);

    uint16 private constant BPS = 10_000;

    address public treasury;
    LaunchConfig private _launchConfig;

    constructor(address initialOwner, address initialTreasury, LaunchConfig memory initialConfig)
        Ownable(initialOwner)
    {
        _setTreasury(initialTreasury);
        _setLaunchConfig(initialConfig);
    }

    function launchConfig() external view returns (LaunchConfig memory) {
        return _launchConfig;
    }

    function setLaunchConfig(LaunchConfig calldata newConfig) external onlyOwner {
        _setLaunchConfig(newConfig);
    }

    function setTreasury(address newTreasury) external onlyOwner {
        _setTreasury(newTreasury);
    }

    function _setLaunchConfig(LaunchConfig memory newConfig) private {
        if (
            newConfig.graduationThresholdNative == 0 || newConfig.virtualNativeReserve == 0
                || newConfig.virtualTokenReserve == 0
                || newConfig.virtualNativeReserve >= newConfig.graduationThresholdNative
                || newConfig.sniperTaxStartBps > BPS || newConfig.maxWalletBps > BPS
                || (newConfig.sniperTaxStartBps > 0 && newConfig.sniperTaxDecaySeconds == 0)
                || (newConfig.maxWalletBps > 0 && newConfig.maxWalletWindowSeconds == 0)
        ) {
            revert InvalidLaunchConfig();
        }

        _launchConfig = newConfig;
        emit LaunchConfigUpdated(newConfig);
    }

    function _setTreasury(address newTreasury) private {
        if (newTreasury == address(0)) revert InvalidAddress();

        address previousTreasury = treasury;
        treasury = newTreasury;
        emit TreasuryUpdated(previousTreasury, newTreasury);
    }
}
