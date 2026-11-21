// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

struct LaunchConfig {
    uint256 graduationThresholdNative;
    uint256 virtualNativeReserve;
    uint256 virtualTokenReserve;
    uint16 sniperTaxStartBps;
    uint32 sniperTaxDecaySeconds;
    uint16 maxWalletBps;
    uint32 maxWalletWindowSeconds;
    uint256 launchFeeNative;
}

struct ProtectionConfig {
    bytes32 policyId;
    uint32 windowSeconds;
    uint16 maxBuyBpsPerTransaction;
    uint16 maxBuyBpsPerAddress;
}

enum FeeDestinationType {
    Wallet,
    BuybackSplit,
    Holders
}

struct FeeDestination {
    FeeDestinationType kind;
    uint16 buybackBps;
}

struct LaunchParams {
    string name;
    string symbol;
    string metadataURI;
    address quote;
    address feeRecipient;
    uint16 creatorFeeBps;
    FeeDestination feeDestination;
    uint256 openingBuyNative;
    uint256 openingBuyMinTokens;
}
