import assert from "node:assert/strict";
import test from "node:test";

import { parseDeploymentManifest } from "../src/index.js";

const address = "0x0000000000000000000000000000000000000001";

const core = {
  chainConfig: address,
  quoteRegistry: address,
  protectionPolicyRegistry: address,
  identityRegistry: address,
  factory: address,
  factoryImplementation: address,
  feeVault: address,
  feeVaultImplementation: address,
  curveImplementation: address,
  curveBeacon: address,
  tokenDeployer: address,
  curveProxyDeployer: address,
  hook: address,
  graduationAdapter: address,
  swapRouter: address,
  safe: address,
  timelock: address,
  treasury: address,
};

const v4 = {
  poolManager: address,
  positionManager: address,
  universalRouter: address,
  permit2: address,
  stateView: address,
  quoter: address,
};

test("deployment parser accepts a stage-matched manifest", () => {
  const deployment = parseDeploymentManifest({
    schemaVersion: 1,
    chain: "robinhood",
    stage: "testnet",
    chainId: 46_630,
    deploymentBlock: "123456",
    core,
    v4,
  });

  assert.equal(deployment.chainId, 46_630);
  assert.equal(deployment.deploymentBlock, 123_456n);
});

test("deployment parser rejects mainnet and testnet mismatches", () => {
  assert.throws(
    () =>
      parseDeploymentManifest({
        schemaVersion: 1,
        chain: "robinhood",
        stage: "mainnet",
        chainId: 46_630,
        deploymentBlock: "1",
        core,
        v4,
      }),
    /does not match mainnet/u,
  );
});

test("deployment parser rejects malformed addresses", () => {
  assert.throws(
    () =>
      parseDeploymentManifest({
        schemaVersion: 1,
        chain: "robinhood",
        stage: "mainnet",
        chainId: 4_663,
        deploymentBlock: "1",
        core: { ...core, factory: "not-an-address" },
        v4,
      }),
    /core.factory must be a valid EVM address/u,
  );
});
