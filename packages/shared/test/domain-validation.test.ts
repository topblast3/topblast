import assert from "node:assert/strict";
import test from "node:test";

import {
  assertExecutableRoute,
  isTerminalGraduationStatus,
  validateLaunchEconomics,
  validateQuoteRequest,
  validateTokenMetadata,
} from "../src/index.js";

const address = "0x0000000000000000000000000000000000000001" as const;

test("token metadata validation accepts a valid IPFS payload", () => {
  const errors = validateTokenMetadata({
    name: "Example Token",
    symbol: "EXAMPLE",
    description: "A test token.",
    imageUrl: "ipfs://example",
    websiteUrl: null,
    xUrl: null,
  });

  assert.deepEqual(errors, []);
});

test("launch economics reject excessive creator fees", () => {
  const errors = validateLaunchEconomics({
    creatorFeeBps: 1_001,
    openingBuyWei: 0n,
    graduationThresholdWei: 1n,
  });

  assert.deepEqual(errors, ["Creator fee must not exceed 10 percent"]);
});

test("quote validation rejects non-positive amounts", () => {
  const errors = validateQuoteRequest({
    chainId: 46_630,
    token: address,
    sender: address,
    recipient: address,
    side: "buy",
    amountIn: 0n,
    slippageBps: 100,
  });

  assert.deepEqual(errors, ["Quote input amount must be positive"]);
});

test("non-executable routes return the configured reason", () => {
  assert.throws(
    () =>
      assertExecutableRoute({
        venue: "uniswap-v4",
        token: address,
        poolManager: address,
        universalRouter: address,
        permit2: address,
        quoter: address,
        curve: address,
        poolKey: { currency0: address, currency1: address, fee: 0, tickSpacing: 60, hooks: address },
        hook: address,
        executable: false,
        unavailableReason: "Fork verification is pending",
      }),
    /Fork verification is pending/u,
  );
});

test("graduation terminal-state helper distinguishes active work", () => {
  assert.equal(isTerminalGraduationStatus("graduated"), true);
  assert.equal(isTerminalGraduationStatus("failed"), true);
  assert.equal(isTerminalGraduationStatus("graduating"), false);
});
