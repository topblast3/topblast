import assert from "node:assert/strict";
import test from "node:test";

import {
  initialNetworkKey,
  nativeSymbol,
  networkStorageKey,
  officialXProfile,
  parseNetworkKey,
  webNetworks,
} from "../src/network-state";

test("network state accepts only supported Robinhood and Elysium networks", () => {
  assert.equal(parseNetworkKey("testnet"), "robinhood-testnet");
  assert.equal(parseNetworkKey("mainnet"), "robinhood-mainnet");
  assert.equal(parseNetworkKey("elysium-testnet"), "elysium-testnet");
  assert.equal(parseNetworkKey("local"), null);
  assert.equal(parseNetworkKey(null), null);
});

test("network state defaults safely to Robinhood testnet", () => {
  assert.equal(initialNetworkKey(undefined), "robinhood-testnet");
  assert.equal(initialNetworkKey("unexpected"), "robinhood-testnet");
  assert.equal(initialNetworkKey("mainnet"), "robinhood-mainnet");
  assert.equal(initialNetworkKey("elysium-testnet"), "elysium-testnet");
});

test("Elysium networks use HYPE and the Kinetiq chain IDs", () => {
  assert.equal(webNetworks["elysium-testnet"].chainId, 99_801);
  assert.equal(webNetworks["elysium-mainnet"].chainId, 99_901);
  assert.equal(nativeSymbol(99_801), "HYPE");
  assert.equal(nativeSymbol(46_630), "ETH");
});

test("network definitions use an isolated Topblast storage key", () => {
  assert.equal(networkStorageKey, "topblast.network.v2");
  assert.equal(webNetworks["robinhood-testnet"].chainId, 46_630);
  assert.equal(webNetworks["robinhood-mainnet"].chainId, 4_663);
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
