import assert from "node:assert/strict";
import test from "node:test";

import { parseAddress, parseRuntimeEnvironment } from "../src/index.js";

const testnetEnvironment = {
  TOPBLAST_NETWORK: "testnet",
  TOPBLAST_CHAIN_ID: "46630",
  TOPBLAST_RPC_URL: "https://rpc.example.test",
  TOPBLAST_PUBLIC_API_URL: "http://localhost:3001",
};

test("runtime environment accepts matching Robinhood testnet configuration", () => {
  const environment = parseRuntimeEnvironment(testnetEnvironment);

  assert.equal(environment.target.chainId, 46_630);
  assert.equal(environment.target.stage, "testnet");
  assert.equal(environment.rpcUrl.hostname, "rpc.example.test");
  assert.equal(environment.databaseUrl, null);
});

test("runtime environment rejects a mismatched chain ID", () => {
  assert.throws(
    () => parseRuntimeEnvironment({ ...testnetEnvironment, TOPBLAST_CHAIN_ID: "4663" }),
    /does not match robinhood-testnet/u,
  );
});

test("runtime environment rejects insecure remote HTTP endpoints", () => {
  assert.throws(
    () => parseRuntimeEnvironment({ ...testnetEnvironment, TOPBLAST_RPC_URL: "http://rpc.test" }),
    /must use HTTPS/u,
  );
});

test("mainnet environment rejects a testnet RPC hostname", () => {
  assert.throws(
    () =>
      parseRuntimeEnvironment({
        ...testnetEnvironment,
        TOPBLAST_NETWORK: "mainnet",
        TOPBLAST_CHAIN_ID: "4663",
        TOPBLAST_RPC_URL: "https://rpc.testnet.chain.robinhood.com",
      }),
    /hostname conflicts with mainnet/u,
  );
});

test("address parser returns a checksummed address", () => {
  assert.equal(
    parseAddress("0x000000000000000000000000000000000000dead", "burnAddress"),
    "0x000000000000000000000000000000000000dEaD",
  );
});

test("address parser rejects malformed input", () => {
  assert.throws(() => parseAddress("0x1234", "factory"), /factory must be a valid EVM address/u);
});
