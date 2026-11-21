import assert from "node:assert/strict";
import test from "node:test";

import { assertRpcChainIdentity, parseRpcChainId } from "../src/index.js";

test("RPC chain ID parser accepts canonical hexadecimal results", () => {
  assert.equal(parseRpcChainId("0x1237"), 4_663);
  assert.equal(parseRpcChainId("0xb626"), 46_630);
});

test("RPC chain ID parser rejects malformed results", () => {
  assert.throws(() => parseRpcChainId("4663"), /hexadecimal string/u);
  assert.throws(() => parseRpcChainId(null), /hexadecimal string/u);
});

test("RPC identity assertion rejects the wrong network", () => {
  assert.throws(
    () => assertRpcChainIdentity({ expectedChainId: 4_663, actualChainId: 46_630 }),
    /does not match expected chain ID/u,
  );
});
