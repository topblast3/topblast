import assert from "node:assert/strict";
import test from "node:test";

import {
  buildApprovalTransaction,
  buildBuyTransaction,
  buildGraduateTransaction,
  buildSellTransaction,
} from "../src/trade-transaction";

const router = `0x${"1".repeat(40)}` as const;
const token = `0x${"2".repeat(40)}` as const;
const recipient = `0x${"3".repeat(40)}` as const;

test("buy transaction sends native value through the deployed router", () => {
  const transaction = buildBuyTransaction({
    router,
    token,
    recipient,
    amountIn: 10n,
    minimumOut: 20n,
  });

  assert.equal(transaction.to, router);
  assert.equal(transaction.value, "0xa");
  assert.match(transaction.data, /^0x[0-9a-f]+$/u);
});

test("sell flow encodes an exact approval followed by a zero-value router call", () => {
  const approval = buildApprovalTransaction({ router, token, amount: 30n });
  const sell = buildSellTransaction({
    router,
    token,
    recipient,
    amountIn: 30n,
    minimumOut: 15n,
  });

  assert.equal(approval.to, token);
  assert.equal(approval.value, "0x0");
  assert.equal(sell.to, router);
  assert.equal(sell.value, "0x0");
  assert.notEqual(approval.data, sell.data);
});

test("manual graduation fallback encodes a zero-value call to the curve", () => {
  const curve = `0x${"4".repeat(40)}` as const;
  const transaction = buildGraduateTransaction(curve);

  assert.equal(transaction.to, curve);
  assert.equal(transaction.value, "0x0");
  assert.equal(transaction.data, "0xd3618cca");
});
