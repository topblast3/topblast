import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import {
  parseHexChainId,
  parseWalletAccount,
  parseWalletConnector,
  shortAccount,
  walletConnectProjectId,
} from "../src/wallet-state";

test("wallet state validates accounts and hexadecimal chain IDs", () => {
  const account = "0x1111111111111111111111111111111111111111";
  assert.equal(parseWalletAccount(account), account);
  assert.equal(parseWalletAccount("0x1234"), null);
  assert.equal(parseHexChainId("0xb626"), 46_630);
  assert.equal(parseHexChainId("46630"), null);
  assert.equal(parseHexChainId(46_630), 46_630);
  assert.equal(parseHexChainId(0), null);
});

test("WalletConnect stays disabled until a project ID is configured", () => {
  assert.equal(walletConnectProjectId(undefined), null);
  assert.equal(walletConnectProjectId("   "), null);
  const projectId = randomUUID().replaceAll("-", "");
  assert.equal(walletConnectProjectId(` ${projectId} `), projectId);
  assert.equal(parseWalletConnector("walletconnect"), "walletconnect");
  assert.equal(parseWalletConnector("other"), null);
});

test("wallet account labels remain recognizable without exposing the full value", () => {
  assert.equal(shortAccount("0x1111111111111111111111111111111111111111"), "0x1111…1111");
});
