import assert from "node:assert/strict";
import test from "node:test";

import {
  initialNetworkStage,
  networkStorageKey,
  officialXProfile,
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

test("official X profile normalizes configured handles and URLs", () => {
  assert.deepEqual(officialXProfile(undefined), {
    url: "https://x.com/topblast3",
    handle: "topblast3",
  });
  assert.deepEqual(officialXProfile("@topblast_io"), {
    url: "https://x.com/topblast_io",
    handle: "topblast_io",
  });
  assert.deepEqual(officialXProfile("https://x.com/topblast_app"), {
    url: "https://x.com/topblast_app",
    handle: "topblast_app",
  });
});
