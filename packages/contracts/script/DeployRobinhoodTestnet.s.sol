// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { DeployTopblastTestnet } from "./DeployTopblastTestnet.s.sol";

/// @notice Name kept for the recorded Robinhood testnet broadcast; the logic lives in
/// DeployTopblastTestnet, which also deploys Elysium Testnet.
contract DeployRobinhoodTestnet is DeployTopblastTestnet { }
