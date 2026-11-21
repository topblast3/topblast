import assert from "node:assert/strict";
import test from "node:test";

import { robinhoodMainnetV4, robinhoodMainnetWrappedNative } from "../src/index.js";

test("Robinhood mainnet v4 addresses match the official deployment registry", () => {
  assert.equal(robinhoodMainnetV4.poolManager, "0x8366a39CC670B4001A1121B8F6A443A643e40951");
  assert.equal(robinhoodMainnetV4.positionManager, "0x58daec3116aae6D93017bAAea7749052E8a04fA7");
  assert.equal(robinhoodMainnetV4.universalRouter, "0x8876789976dEcBfCbBbe364623C63652db8C0904");
  assert.equal(robinhoodMainnetV4.permit2, "0x000000000022D473030F116dDEE9F6B43aC78BA3");
  assert.equal(robinhoodMainnetV4.stateView, "0xF3334192D15450CdD385c8B70e03f9A6bD9E673b");
  assert.equal(robinhoodMainnetV4.quoter, "0x8Dc178eFB8111BB0973Dd9d722ebeFF267c98F94");
  assert.equal(robinhoodMainnetWrappedNative, "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73");
});
