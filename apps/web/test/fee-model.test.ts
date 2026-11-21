import assert from "node:assert/strict";
import test from "node:test";

import { calculateFeeBreakdown } from "../src/fee-model";

test("fee breakdown preserves the immutable protocol split", () => {
  const fee = calculateFeeBreakdown(100, 200);

  assert.equal(fee.protocolFee, 1);
  assert.equal(fee.creatorFee, 2);
  assert.equal(fee.buybackAllocation, 0.8);
  assert.equal(fee.treasuryAllocation, 0.2);
  assert.equal(fee.netTradeAmount, 97);
});

test("fee breakdown bounds invalid public inputs", () => {
  assert.equal(calculateFeeBreakdown(Number.NaN, -10).tradeAmount, 0);
  assert.equal(calculateFeeBreakdown(100, 5_000).creatorFee, 10);
});
