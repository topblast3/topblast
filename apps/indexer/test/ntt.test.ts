import assert from "node:assert/strict";
import test from "node:test";
import { encodeAbiParameters, encodeEventTopics, type Address, type Hex } from "viem";

import {
  extractNttManagers,
  nttDeployerAbi,
  nttManagerAbi,
  otherNttChain,
  pairSentTransfers,
} from "../src/worker-ntt.js";
import type { RpcLog } from "../src/worker-events.js";

const MANAGER = "0x1111111111111111111111111111111111111111" as Address;
const OTHER_MANAGER = "0x2222222222222222222222222222222222222222" as Address;
const TOKEN = "0x3333333333333333333333333333333333333333" as Address;
const TX_A = `0x${"a".repeat(64)}` as Hex;
const TX_B = `0x${"b".repeat(64)}` as Hex;
const DIGEST_A = `0x${"d".repeat(64)}` as Hex;
const DIGEST_B = `0x${"e".repeat(64)}` as Hex;
const RECIPIENT = `0x${"0".repeat(24)}${"4".repeat(40)}` as Hex;

function log(address: Address, topics: Hex[], data: Hex, tx: Hex, logIndex: number): RpcLog {
  return {
    address,
    topics,
    data,
    blockNumber: 10n,
    blockHash: `0x${"f".repeat(64)}`,
    transactionHash: tx,
    logIndex,
  };
}

function detailedSent(address: Address, tx: Hex, logIndex: number, amount: bigint, chain: number) {
  const topics = encodeEventTopics({
    abi: nttManagerAbi,
    eventName: "TransferSent",
    args: { recipient: RECIPIENT, refundAddress: RECIPIENT },
  } as never) as Hex[];
  const data = encodeAbiParameters(
    [{ type: "uint256" }, { type: "uint256" }, { type: "uint16" }, { type: "uint64" }],
    [amount, 0n, chain, 7n],
  );
  return log(address, topics, data, tx, logIndex);
}

function digestSent(address: Address, tx: Hex, logIndex: number, digest: Hex) {
  const item = nttManagerAbi.find(
    (entry) => entry.type === "event" && entry.name === "TransferSent" && entry.inputs.length === 1,
  )!;
  const topics = encodeEventTopics({ abi: [item], args: { digest } } as never) as Hex[];
  return log(address, topics, "0x", tx, logIndex);
}

test("NTT sends pair the detailed TransferSent with the digest emitted after it", () => {
  const transfers = pairSentTransfers([
    digestSent(MANAGER, TX_B, 5, DIGEST_B),
    detailedSent(MANAGER, TX_A, 1, 1_000n, 74),
    detailedSent(MANAGER, TX_B, 4, 2_000n, 72),
    digestSent(MANAGER, TX_A, 2, DIGEST_A),
    // A digest without its detailed event (other manager) is skipped.
    digestSent(OTHER_MANAGER, TX_A, 3, DIGEST_B),
  ]);

  assert.equal(transfers.length, 2);
  assert.deepEqual(
    transfers.map((item) => [item.digest, item.amount, item.destinationChainId, item.sequence]),
    [
      [DIGEST_A, 1_000n, 99_901, 7n],
      [DIGEST_B, 2_000n, 4_663, 7n],
    ],
  );
  assert.equal(transfers[0]!.recipient, RECIPIENT);
  assert.equal(transfers[0]!.log.logIndex, 1);
});

test("NttMinterSet links a manager to its token", () => {
  const topics = encodeEventTopics({
    abi: nttDeployerAbi,
    eventName: "NttMinterSet",
    args: { token: TOKEN, nttManager: MANAGER },
  }) as Hex[];
  assert.deepEqual(extractNttManagers([log(TOKEN, topics, "0x", TX_A, 0)]), [MANAGER]);
});

test("NTT Mode pairs Robinhood with Elysium only", () => {
  assert.equal(otherNttChain(4_663), 99_901);
  assert.equal(otherNttChain(99_901), 4_663);
  assert.throws(() => otherNttChain(46_630));
});
