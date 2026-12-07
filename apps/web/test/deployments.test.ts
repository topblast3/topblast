import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  coreContracts,
  explorerAddressUrl,
  shortAddress,
  testnetDeployment,
  uniswapV4Contracts,
} from "../src/deployments";
import { webNetworks } from "../src/network-state";

const bootstrapUrl = new URL("../../../deploy/robinhood-testnet-bootstrap.json", import.meta.url);

interface BootstrapRecord {
  chainId: number;
  deploymentBlock: number;
  core: Record<string, string>;
  v4: Record<string, string>;
  verification: { receiptCount: number; successfulReceiptCount: number };
}

async function readBootstrap(): Promise<BootstrapRecord> {
  return JSON.parse(await readFile(bootstrapUrl, "utf8")) as BootstrapRecord;
}

function asRecord(entries: readonly { key: string; address: string }[]): Record<string, string> {
  return Object.fromEntries(entries.map((entry) => [entry.key, entry.address]));
}

test("deployed core contracts match the testnet bootstrap record", async () => {
  const bootstrap = await readBootstrap();
  assert.deepEqual(asRecord(coreContracts), bootstrap.core);
  assert.deepEqual(asRecord(uniswapV4Contracts), bootstrap.v4);
});

test("deployment metadata matches the bootstrap record and web network", async () => {
  const bootstrap = await readBootstrap();
  assert.equal(testnetDeployment.chainId, bootstrap.chainId);
  assert.equal(testnetDeployment.deploymentBlock, bootstrap.deploymentBlock);
  assert.equal(testnetDeployment.transactionCount, bootstrap.verification.receiptCount);
  assert.equal(
    testnetDeployment.successfulTransactionCount,
    bootstrap.verification.successfulReceiptCount,
  );
  assert.equal(testnetDeployment.explorerUrl, webNetworks["robinhood-testnet"].explorerUrl);
  assert.equal(asRecord(coreContracts).factory, webNetworks["robinhood-testnet"].factoryAddress);
});

test("explorer links and short addresses are formatted", () => {
  const address = "0xDcED2F2C1cB310a8E076b9C829660103eDf0F908";
  assert.equal(
    explorerAddressUrl(address),
    `https://robin.etherscan.io/address/${address}`,
  );
  assert.equal(
    explorerAddressUrl(address, testnetDeployment.explorerUrl),
    `https://explorer.testnet.chain.robinhood.com/address/${address}`,
  );
  assert.equal(shortAddress(address), "0xDcED…F908");
});
