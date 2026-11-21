import assert from "node:assert/strict";
import test from "node:test";

import {
  getRobinhoodTarget,
  isRobinhoodChainId,
  robinhoodChainIds,
  robinhoodTargets,
} from "../src/index.js";

test("Robinhood targets use the approved chain IDs", () => {
  assert.equal(robinhoodTargets.mainnet.chainId, 4_663);
  assert.equal(robinhoodTargets.testnet.chainId, 46_630);
  assert.equal(robinhoodChainIds.mainnet, 4_663);
  assert.equal(robinhoodChainIds.testnet, 46_630);
});

test("target lookup returns the matching stage", () => {
  assert.equal(getRobinhoodTarget("mainnet").key, "robinhood-mainnet");
  assert.equal(getRobinhoodTarget("testnet").key, "robinhood-testnet");
});

test("chain targets expose official public endpoints", () => {
  assert.equal(robinhoodTargets.mainnet.publicRpcUrl, "https://rpc.mainnet.chain.robinhood.com");
  assert.equal(
    robinhoodTargets.testnet.explorerUrl,
    "https://explorer.testnet.chain.robinhood.com",
  );
});

test("chain ID validation rejects unrelated chains", () => {
  assert.equal(isRobinhoodChainId(4_663), true);
  assert.equal(isRobinhoodChainId(46_630), true);
  assert.equal(isRobinhoodChainId(1), false);
});
