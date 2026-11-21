import assert from "node:assert/strict";
import test from "node:test";

import { parseHexChainId, parseWalletAccount, shortAccount } from "../src/wallet-state";

test("wallet state validates accounts and hexadecimal chain IDs", () => {
  const account = "0x1111111111111111111111111111111111111111";
  assert.equal(parseWalletAccount(account), account);
  assert.equal(parseWalletAccount("0x1234"), null);
  assert.equal(parseHexChainId("0xb626"), 46_630);
  assert.equal(parseHexChainId("46630"), null);
});

test("wallet account labels remain recognizable without exposing the full value", () => {
  assert.equal(shortAccount("0x1111111111111111111111111111111111111111"), "0x1111…1111");
});
