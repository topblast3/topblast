import assert from "node:assert/strict";
import test from "node:test";

import { formatDecimalUnits, parseDecimalUnits } from "../src/trade-quote-state";

test("trade amount parsing preserves 18-decimal precision", () => {
  assert.equal(parseDecimalUnits("1"), 1_000_000_000_000_000_000n);
  assert.equal(parseDecimalUnits("0.100000000000000001"), 100_000_000_000_000_001n);
  assert.equal(parseDecimalUnits("1.0000000000000000001"), null);
  assert.equal(parseDecimalUnits("1e3"), null);
});

test("quote formatting avoids floating-point conversion", () => {
  assert.equal(formatDecimalUnits("1000000000000000010"), "1");
  assert.equal(formatDecimalUnits("1234567890000000000"), "1.234567");
  assert.equal(formatDecimalUnits("invalid"), "—");
});
