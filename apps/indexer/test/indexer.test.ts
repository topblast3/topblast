import assert from "node:assert/strict";
import test from "node:test";
import { encodeAbiParameters, encodeEventTopics, parseAbi } from "viem";

import {
  BlockProcessor,
  createBackfillRanges,
  decodeTrackedLog,
  eventKey,
  projectEvent,
  type Checkpoint,
  type EventEnricher,
  type EventLocation,
  type IndexedBlock,
  type IndexerStore,
  type TokenLaunchedEvent,
  type TopBlastEvent,
} from "../src/index.js";

const HASH_A = `0x${"a".repeat(64)}` as const;
const HASH_B = `0x${"b".repeat(64)}` as const;
const HASH_C = `0x${"c".repeat(64)}` as const;
const ADDRESS_A = `0x${"1".repeat(40)}` as const;
const ADDRESS_B = `0x${"2".repeat(40)}` as const;
const ADDRESS_C = `0x${"3".repeat(40)}` as const;

test("bounded backfill ranges are contiguous", () => {
  const ranges = createBackfillRanges({
    fromBlock: 100n,
    toBlock: 350n,
    maxBlocksPerRequest: 100n,
  });

  assert.deepEqual(ranges, [
    { fromBlock: 100n, toBlock: 199n },
    { fromBlock: 200n, toBlock: 299n },
    { fromBlock: 300n, toBlock: 350n },
  ]);
});

test("block processing is idempotent for an identical checkpoint", async () => {
  const store = new MemoryStore({ blockNumber: 10n, blockHash: HASH_A });
  const processor = new BlockProcessor(store, {
    deploymentBlock: 1n,
    maxReorganizationDepth: 20n,
  });
  const block = createBlock(10n, HASH_A, HASH_B);

  assert.equal(await processor.process(block, []), "duplicate");
  assert.equal(store.committed.length, 0);
});

test("block processing rolls back to a known reorganization parent", async () => {
  const store = new MemoryStore({ blockNumber: 12n, blockHash: HASH_C });
  store.ancestors.set(HASH_A, { blockNumber: 10n, blockHash: HASH_A });
  const processor = new BlockProcessor(store, {
    deploymentBlock: 1n,
    maxReorganizationDepth: 20n,
  });

  const result = await processor.process(createBlock(11n, HASH_B, HASH_A), []);

  assert.equal(result, "committed");
  assert.deepEqual(store.rollbacks, [10n]);
  assert.equal(store.committed.length, 1);
});

test("token launch projection includes deterministic identity and metadata", () => {
  const event = createTokenLaunchEvent();
  const [mutation] = projectEvent(event);

  assert.equal(eventKey(event), `46630:${HASH_B}:3`);
  assert.equal(mutation?.table, "tokens");
  assert.equal(mutation?.operation, "upsert");
  assert.equal(mutation?.values.tokenAddress, ADDRESS_A);
  assert.equal(mutation?.values.metadataUri, "ipfs://topblast-test");
});

test("ABI decoder converts a curve trade without enrichment", async () => {
  const abi = parseAbi([
    "event CurveTrade(address indexed token, address indexed recipient, bool indexed isBuy, uint256 nativeAmount, uint256 tokenAmount, uint256 nativeRaised)",
  ]);
  const events = await decodeTrackedLog(
    {
      kind: "curve",
      location: eventLocation(),
      topics: eventTopics(
        encodeEventTopics({
          abi,
          eventName: "CurveTrade",
          args: { token: ADDRESS_A, recipient: ADDRESS_B, isBuy: true },
        }),
      ),
      data: encodeAbiParameters(
        [{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }],
        [10n, 20n, 30n],
      ),
    },
    unusedEnricher,
  );

  assert.deepEqual(events[0]?.args, {
    token: ADDRESS_A,
    recipient: ADDRESS_B,
    isBuy: true,
    nativeAmount: 10n,
    tokenAmount: 20n,
    nativeRaised: 30n,
  });
});

test("ABI decoder keeps the complete protocol fee amount", async () => {
  const abi = parseAbi([
    "event ProtocolFeeDeposited(address indexed token, uint256 treasuryAmount, uint256 buybackAmount)",
  ]);
  const events = await decodeTrackedLog(
    {
      kind: "fee-vault",
      location: eventLocation(),
      topics: eventTopics(
        encodeEventTopics({
          abi,
          eventName: "ProtocolFeeDeposited",
          args: { token: ADDRESS_A },
        }),
      ),
      data: encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [80n, 20n]),
    },
    unusedEnricher,
  );

  assert.equal(events[0]?.name, "ProtocolFeeDeposited");
  assert.equal(events[0]?.args.amount, 100n);
});

test("identity registry updates decode and project without inferred verification", async () => {
  const abi = parseAbi([
    "event AttestationUpdated(address indexed account, bytes32 indexed attestationId, uint64 expiresAt)",
  ]);
  const events = await decodeTrackedLog(
    {
      kind: "identity-registry",
      location: eventLocation(),
      topics: eventTopics(
        encodeEventTopics({
          abi,
          eventName: "AttestationUpdated",
          args: { account: ADDRESS_A, attestationId: HASH_A },
        }),
      ),
      data: encodeAbiParameters([{ type: "uint64" }], [2_000_000_000n]),
    },
    unusedEnricher,
  );

  assert.deepEqual(events[0]?.args, {
    account: ADDRESS_A,
    attestationId: HASH_A,
    expiresAt: 2_000_000_000n,
  });
  const [mutation] = projectEvent(events[0] as TopBlastEvent);
  assert.equal(mutation?.table, "identities");
  assert.equal(mutation?.values.revoked, false);
  assert.deepEqual(mutation?.values.expiresAt, new Date("2033-05-18T03:33:20.000Z"));
});

test("zero identity attestation projects as an explicit revocation", () => {
  const event: TopBlastEvent = {
    name: "AttestationUpdated",
    location: eventLocation(),
    args: {
      account: ADDRESS_A,
      attestationId: `0x${"0".repeat(64)}`,
      expiresAt: 0n,
    },
  };

  const [mutation] = projectEvent(event);
  assert.equal(mutation?.values.revoked, true);
  assert.equal(mutation?.values.expiresAt, null);
});

const unusedEnricher: EventEnricher = {
  enrichLaunch: async () => {
    throw new Error("Launch enrichment was not expected");
  },
  enrichPositionBurn: async () => {
    throw new Error("Position enrichment was not expected");
  },
};

class MemoryStore implements IndexerStore {
  checkpoint: Checkpoint | null;
  readonly ancestors = new Map<string, Checkpoint>();
  readonly rollbacks: bigint[] = [];
  readonly committed: IndexedBlock[] = [];

  constructor(checkpoint: Checkpoint | null) {
    this.checkpoint = checkpoint;
  }

  async getCheckpoint(): Promise<Checkpoint | null> {
    return this.checkpoint;
  }

  async findCanonicalBlock(_chainId: number, blockHash: string): Promise<Checkpoint | null> {
    return this.ancestors.get(blockHash) ?? null;
  }

  async rollbackAfter(_chainId: number, blockNumber: bigint): Promise<void> {
    this.rollbacks.push(blockNumber);
  }

  async commitBlock(block: IndexedBlock, _events: readonly TopBlastEvent[]): Promise<void> {
    this.committed.push(block);
    this.checkpoint = { blockNumber: block.number, blockHash: block.hash };
  }
}

function createBlock(number: bigint, hash: `0x${string}`, parentHash: `0x${string}`): IndexedBlock {
  return {
    chainId: 46_630,
    number,
    hash,
    parentHash,
    timestamp: new Date("2026-11-21T00:00:00.000Z"),
  };
}

function createTokenLaunchEvent(): TokenLaunchedEvent {
  return {
    name: "TokenLaunched",
    location: {
      chainId: 46_630,
      blockNumber: 10n,
      blockHash: HASH_A,
      blockTimestamp: new Date("2026-11-21T00:00:00.000Z"),
      transactionHash: HASH_B,
      logIndex: 3,
      contractAddress: ADDRESS_C,
    },
    args: {
      token: ADDRESS_A,
      curve: ADDRESS_B,
      creator: ADDRESS_C,
      feeRecipient: ADDRESS_C,
      quote: null,
      name: "Topblast Test",
      symbol: "TBLAST",
      metadataUri: "ipfs://topblast-test",
      metadataHash: HASH_A,
      imageHash: HASH_B,
      creatorFeeBps: 500,
      launchId: HASH_C,
    },
  };
}

function eventLocation(): EventLocation {
  return {
    chainId: 46_630,
    blockNumber: 10n,
    blockHash: HASH_A,
    blockTimestamp: new Date("2026-11-21T00:00:00.000Z"),
    transactionHash: HASH_B,
    logIndex: 3,
    contractAddress: ADDRESS_C,
  };
}

function eventTopics(values: readonly unknown[]): readonly `0x${string}`[] {
  if (!values.every((value) => typeof value === "string" && value.startsWith("0x"))) {
    throw new Error("Test event topics are invalid");
  }
  return values as readonly `0x${string}`[];
}

test("graduated pool ID matches the live $EARTH pool on Robinhood testnet", async () => {
  const { topblastPoolId } = await import("../src/worker-v4.js");
  assert.equal(
    topblastPoolId("0x35fa82B1D0adC9321dbc6801c65Dc804c60Bde2B", {
      poolManager: "0x8366a39cC670B4001a1121B8F6a443A643e40951",
      hook: "0x83634A610c43151159574d94b00D4b4FB965A0CC",
      lpFee: 0,
      tickSpacing: 60,
    }),
    "0x0c1d9f3e651c5ed19a603c30902698cca8d68752f4cff17d2cc5dcda855f0881",
  );
});

test("v4 swaps map to trader-facing native amounts after hook fees", async () => {
  const { v4Trade } = await import("../src/worker-v4.js");
  // Buy of 1 ETH with 2% hook fees: the pool receives 0.98 ETH.
  assert.deepEqual(v4Trade(-980n * 10n ** 15n, 5_000n, 100n), {
    side: "buy",
    nativeAmount: 10n ** 18n,
    tokenAmount: 5_000n,
  });
  // Sell: the pool pays 1 ETH gross, the trader keeps 0.98 ETH.
  assert.deepEqual(v4Trade(10n ** 18n, -5_000n, 100n), {
    side: "sell",
    nativeAmount: 980n * 10n ** 15n,
    tokenAmount: 5_000n,
  });
  assert.equal(v4Trade(0n, 0n, 100n), null);
});
