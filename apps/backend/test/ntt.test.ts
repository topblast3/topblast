import assert from "node:assert/strict";
import test from "node:test";

import type { Address } from "@topblast/shared";

import { createBackendHandler, type BackendServices } from "../src/http-handler.js";
import { NttTransferService, transferView } from "../src/ntt-transfer-service.js";
import type { QueryClient } from "../src/postgres-identity-repository.js";
import { PostgresRouteRepository } from "../src/postgres-route-repository.js";
import { nttStatus, PostgresTokenRepository } from "../src/postgres-token-repository.js";

const TOKEN = "0x00000000000000000000000000000000000000aa" as Address;
const HOOK = "0x0000000000000000000000000000000000000c44" as Address;
const NTT_HOOK = "0x0000000000000000000000000000000000000d44" as Address;
const MANAGER = "0x0000000000000000000000000000000000000e01" as Address;
const SPOKE_MANAGER = "0x0000000000000000000000000000000000000e02" as Address;

function tokenRow(extra: Record<string, unknown>) {
  return {
    chain_id: 4_663,
    token_address: TOKEN,
    curve_address: "0x0000000000000000000000000000000000000002",
    creator_address: "0x0000000000000000000000000000000000000003",
    name: "Bridge Cat",
    symbol: "BCAT",
    metadata_uri: "ipfs://bridge-cat",
    metadata_hash: `0x${"a".repeat(64)}`,
    image_hash: `0x${"b".repeat(64)}`,
    lifecycle_status: "graduated",
    native_raised: "0",
    launch_transaction_hash: `0x${"c".repeat(64)}`,
    launch_block: "100",
    graduation_started_at: null,
    ...extra,
  };
}

function fixedDatabase(rows: readonly unknown[], seen: string[] = []): QueryClient {
  return {
    query: async <Row>(text: string) => {
      seen.push(text);
      return rows as readonly Row[];
    },
  };
}

test("NTT bridge status opens only after the keeper finished on both chains", () => {
  const open = [
    { chainId: 4_663 as const, manager: MANAGER, paused: false, totalSupply: 1n },
    { chainId: 99_901 as const, manager: SPOKE_MANAGER, paused: false, totalSupply: 0n },
  ];
  assert.equal(nttStatus(false, "pending", []), "awaiting-graduation");
  assert.equal(nttStatus(true, "in-progress", open), "expanding");
  assert.equal(nttStatus(true, "awaiting-multisig", open), "expanding");
  assert.equal(nttStatus(true, "completed", open.slice(0, 1)), "expanding");
  assert.equal(nttStatus(true, "completed", open), "live");
  assert.equal(nttStatus(true, "completed", [open[0]!, { ...open[1]!, paused: true }]), "paused");
});

test("Postgres token repository maps NTT Mode tokens and skips NTT columns when off", async () => {
  const row = tokenRow({
    ntt_home_chain_id: 4_663,
    ntt_spoke_chain_id: 99_901,
    ntt_graduated: true,
    ntt_status: "completed",
    ntt_bridges: [
      { chain_id: 4_663, manager_address: MANAGER, paused: false, total_supply: "900" },
      { chain_id: 99_901, manager_address: SPOKE_MANAGER, paused: false, total_supply: "100" },
    ],
  });
  const token = await new PostgresTokenRepository(fixedDatabase([row]), true).findByAddress(
    4_663,
    TOKEN,
  );
  assert.equal(token?.ntt?.status, "live");
  assert.equal(token?.ntt?.spokeChainId, 99_901);
  assert.deepEqual(
    token?.ntt?.chains.map((chain) => [chain.chainId, chain.totalSupply]),
    [
      [4_663, 900n],
      [99_901, 100n],
    ],
  );

  const singleChain = await new PostgresTokenRepository(
    fixedDatabase([tokenRow({ ntt_home_chain_id: null })]),
    true,
  ).findByAddress(4_663, TOKEN);
  assert.equal(singleChain?.ntt, null);

  const seen: string[] = [];
  const off = new PostgresTokenRepository(fixedDatabase([tokenRow({})], seen));
  assert.equal((await off.findByAddress(4_663, TOKEN))?.ntt, null);
  assert.deepEqual(await off.list(4_663, 20, null, "ntt"), []);
  assert.ok(seen.every((text) => !text.includes("ntt_")));
});

test("Graduated NTT tokens route through the NTT launch stack's hook", async () => {
  const network = {
    v4: {
      poolManager: "0x0000000000000000000000000000000000000f01" as Address,
      positionManager: "0x0000000000000000000000000000000000000f02" as Address,
      universalRouter: "0x0000000000000000000000000000000000000f03" as Address,
      permit2: "0x0000000000000000000000000000000000000f04" as Address,
      stateView: "0x0000000000000000000000000000000000000f05" as Address,
      quoter: "0x0000000000000000000000000000000000000f06" as Address,
    },
    hook: HOOK,
    nttHook: NTT_HOOK,
    lpFee: 0,
    tickSpacing: 60,
    postGraduationExecutable: true,
  };
  const ntt = await new PostgresRouteRepository(
    fixedDatabase([{ curve_address: TOKEN, lifecycle_status: "graduated", ntt_mode: true }]),
    { 4_663: network },
    true,
  ).resolve(4_663, TOKEN);
  const single = await new PostgresRouteRepository(
    fixedDatabase([{ curve_address: TOKEN, lifecycle_status: "graduated", ntt_mode: false }]),
    { 4_663: network },
    true,
  ).resolve(4_663, TOKEN);

  assert.equal(ntt?.venue === "uniswap-v4" ? ntt.hook : null, NTT_HOOK);
  assert.equal(single?.venue === "uniswap-v4" ? single.hook : null, HOOK);
});

test("NTT transfers link the send to Wormholescan and need a filter", async () => {
  const view = transferView({
    digest: `0x${"d".repeat(64)}`,
    token_address: TOKEN,
    source_chain_id: 4_663,
    destination_chain_id: 99_901,
    sender_address: "0x0000000000000000000000000000000000000005",
    recipient: `0x${"0".repeat(24)}${"5".repeat(40)}`,
    amount: "1000",
    status: "redeemed",
    sent_transaction_hash: `0x${"e".repeat(64)}`,
    sent_at: "2026-12-07T00:00:00.000Z",
    redeemed_transaction_hash: `0x${"f".repeat(64)}`,
    redeemed_at: "2026-12-07T00:01:00.000Z",
  });
  assert.equal(view.wormholescanUrl, `https://wormholescan.io/#/tx/0x${"e".repeat(64)}`);
  assert.equal(view.amount, 1_000n);

  const off = await new NttTransferService(null).list({ token: TOKEN, sender: null, limit: 20 });
  assert.equal(off.ok ? null : off.error.code, "not-found");
  const unfiltered = await new NttTransferService({ list: async () => [] }).list({
    token: null,
    sender: null,
    limit: 20,
  });
  assert.equal(unfiltered.ok ? null : unfiltered.error.code, "invalid-request");
});

test("HTTP handler validates the token list mode and the NTT transfer filters", async () => {
  const lists: unknown[] = [];
  const handler = createBackendHandler({
    tokens: {
      get: async () => ({ ok: true, data: null as never }),
      list: async (...args: unknown[]) => {
        lists.push(args);
        return { ok: true, data: [] };
      },
    },
    nttTransfers: { list: async () => ({ ok: true, data: [] }) },
  } as unknown as BackendServices);

  const ntt = await handler(new Request("https://api.example/v1/tokens?chainId=4663&mode=ntt"));
  const bad = await handler(new Request("https://api.example/v1/tokens?chainId=4663&mode=x"));
  const transfers = await handler(new Request(`https://api.example/v1/ntt/transfers?token=${TOKEN}`));
  const badSender = await handler(new Request("https://api.example/v1/ntt/transfers?sender=0x1"));

  assert.equal(ntt.status, 200);
  assert.deepEqual(lists, [[4_663, 20, null, "ntt"]]);
  assert.equal(bad.status, 400);
  assert.equal(transfers.status, 200);
  assert.equal(badSender.status, 400);
});
