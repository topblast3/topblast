import assert from "node:assert/strict";
import test from "node:test";

import {
  initialNetworkStage,
  networkStorageKey,
  parseNetworkStage,
  webNetworks,
} from "../src/network-state";

test("network state accepts only supported Robinhood environments", () => {
  assert.equal(parseNetworkStage("testnet"), "testnet");
  assert.equal(parseNetworkStage("mainnet"), "mainnet");
  assert.equal(parseNetworkStage("local"), null);
  assert.equal(parseNetworkStage(null), null);
});

test("network state defaults safely to testnet", () => {
  assert.equal(initialNetworkStage(undefined), "testnet");
  assert.equal(initialNetworkStage("unexpected"), "testnet");
  assert.equal(initialNetworkStage("mainnet"), "mainnet");
});

test("network definitions use an isolated Topblast storage key", () => {
  assert.equal(networkStorageKey, "topblast.network-stage.v1");
  assert.equal(webNetworks.testnet.chainId, 46_630);
  assert.equal(webNetworks.mainnet.chainId, 4_663);
});
