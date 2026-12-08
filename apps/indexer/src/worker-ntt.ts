import curveAbi from "@topblast/contracts/abi/TopBlastCurve.json" with { type: "json" };
import type pg from "pg";
import { parseAbi, type Address, type Hex } from "viem";

import { recordEvent, tryDecode, type RpcLog, type WorkerContext } from "./worker-events.js";

/**
 * NTT Mode (Wormhole Native Token Transfers, burn & mint) between Robinhood Chain 4663 and
 * Elysium 99901. Indexing is on only when the chain's NTT launch stack is configured, and only
 * after migration 0006 (ntt_expansions, ntt_bridges, ntt_transfers, tokens.ntt_mode) is applied.
 */
export interface NttIndexConfiguration {
  /** The second launch factory, whose tokens are NTT tokens. */
  readonly factory: Address;
  /** TopBlastNttTokenDeployer: NttTokenDeployed and NttMinterSet. */
  readonly tokenDeployer: Address;
}

export type NttWorkerContext = WorkerContext & {
  readonly getTransactionSender: (hash: Hex) => Promise<Address>;
};

export const nttDeployerAbi = parseAbi([
  "event NttTokenDeployed(address indexed token, bytes32 indexed salt, uint256 indexed homeChainId, bool home)",
  "event NttMinterSet(address indexed token, address indexed nttManager)",
]);

/** NttManager events at the pinned NTT commit (evm/src/interfaces/INttManager.sol). */
export const nttManagerAbi = parseAbi([
  "event TransferSent(bytes32 indexed recipient, bytes32 indexed refundAddress, uint256 amount, uint256 fee, uint16 recipientChain, uint64 msgSequence)",
  "event TransferSent(bytes32 indexed digest)",
  "event TransferRedeemed(bytes32 indexed digest)",
  "event InboundTransferQueued(bytes32 digest)",
  "event OutboundTransferQueued(uint64 queueSequence)",
  "event OutboundTransferRateLimited(address indexed sender, uint64 sequence, uint256 amount, uint256 currentCapacity)",
  "event OutboundTransferCancelled(uint256 sequence, address recipient, uint256 amount)",
  "event Paused(bool paused)",
  "event NotPaused(bool notPaused)",
]);

const nttTokenAbi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function metadataURI() view returns (string)",
  "function imageHash() view returns (bytes32)",
  "function totalSupply() view returns (uint256)",
]);

/** Wormhole chain IDs of the two NTT chains. */
const evmChainOfWormhole: Readonly<Record<number, number>> = { 72: 4_663, 74: 99_901 };
const nttChains = [4_663, 99_901] as const;

export function otherNttChain(chainId: number): number {
  if (chainId === 4_663) return 99_901;
  if (chainId === 99_901) return 4_663;
  throw new Error(`Chain ${chainId} has no NTT Mode`);
}

export function isNttChain(chainId: number): boolean {
  return (nttChains as readonly number[]).includes(chainId);
}

/** One outbound transfer: the detailed TransferSent plus the digest TransferSent right after it. */
export interface NttSentTransfer {
  readonly manager: Address;
  readonly digest: Hex;
  readonly recipient: Hex;
  readonly amount: bigint;
  readonly destinationChainId: number | null;
  readonly sequence: bigint;
  readonly log: RpcLog;
}

/**
 * NttManager emits two TransferSent events per transfer, in this order and in one transaction:
 * the detailed one (amount, destination, sequence) and the one carrying the message digest that
 * the destination chain redeems. Pairs them; an unpaired event is skipped.
 */
export function pairSentTransfers(logs: readonly RpcLog[]): NttSentTransfer[] {
  const sorted = [...logs].sort(compareLogs);
  const pending = new Map<string, { log: RpcLog; args: DetailedSent }>();
  const paired: NttSentTransfer[] = [];
  for (const log of sorted) {
    const decoded = tryDecode(nttManagerAbi, log);
    if (decoded?.eventName !== "TransferSent") continue;
    const key = `${log.transactionHash}:${log.address.toLowerCase()}`;
    const args = decoded.args as Partial<DetailedSent> & { digest?: Hex };
    if (args.digest === undefined) {
      pending.set(key, { log, args: args as DetailedSent });
      continue;
    }
    const detailed = pending.get(key);
    if (!detailed) continue;
    pending.delete(key);
    paired.push({
      manager: log.address,
      digest: args.digest,
      recipient: detailed.args.recipient,
      amount: detailed.args.amount,
      destinationChainId: evmChainOfWormhole[detailed.args.recipientChain] ?? null,
      sequence: detailed.args.msgSequence,
      log: detailed.log,
    });
  }
  return paired;
}

interface MinterSetArgs {
  readonly token: Address;
  readonly nttManager: Address;
}

interface DigestArgs {
  readonly digest: Hex;
}

interface DetailedSent {
  readonly recipient: Hex;
  readonly amount: bigint;
  readonly recipientChain: number;
  readonly msgSequence: bigint;
}

/** Managers newly linked to a token on this chain in these deployer logs (NttMinterSet). */
export function extractNttManagers(deployerLogs: readonly RpcLog[]): Address[] {
  const managers: Address[] = [];
  for (const log of deployerLogs) {
    const decoded = tryDecode(nttDeployerAbi, log);
    if (decoded?.eventName === "NttMinterSet") {
      managers.push((decoded.args as unknown as MinterSetArgs).nttManager);
    }
  }
  return managers;
}

/** NttManagers already linked to a token on this chain. */
export async function knownNttManagers(
  database: Pick<pg.Pool, "query">,
  chainId: number,
): Promise<Address[]> {
  const result = await database.query(
    "select manager_address from ntt_bridges where chain_id = $1",
    [chainId],
  );
  return result.rows.map((row) => row.manager_address as Address);
}

/** NttTokenDeployed (home launch or spoke deploy) and NttMinterSet (bridge linked). */
export async function indexNttDeployerLog(
  client: pg.PoolClient,
  log: RpcLog,
  context: WorkerContext,
): Promise<Address | null> {
  const decoded = tryDecode(nttDeployerAbi, log);
  if (!decoded) return null;
  let touched: Address | null = null;

  if (decoded.eventName === "NttTokenDeployed") {
    const { token, salt, homeChainId, home } = decoded.args as unknown as {
      token: Address;
      salt: Hex;
      homeChainId: bigint;
      home: boolean;
    };
    if (home && Number(homeChainId) === context.chainId) {
      await insertExpansion(client, { token, salt }, context);
    }
  } else {
    const { token, nttManager } = decoded.args as unknown as MinterSetArgs;
    await client.query(
      `insert into ntt_bridges (chain_id, token_address, manager_address, updated_block)
       values ($1, $2, $3, $4)
       on conflict (chain_id, token_address) do update set
         manager_address = excluded.manager_address,
         updated_block = excluded.updated_block,
         updated_at = now()`,
      [context.chainId, token, nttManager, log.blockNumber.toString()],
    );
    touched = token;
  }

  await recordEvent({
    client,
    log,
    name: decoded.eventName,
    payload: decoded.args,
    chainId: context.chainId,
  });
  return touched;
}

async function insertExpansion(
  client: pg.PoolClient,
  args: { token: Address; salt: Hex },
  context: WorkerContext,
) {
  const [name, symbol, metadataUri, imageHash] = await Promise.all([
    context.readContract(args.token, nttTokenAbi, "name"),
    context.readContract(args.token, nttTokenAbi, "symbol"),
    context.readContract(args.token, nttTokenAbi, "metadataURI"),
    context.readContract(args.token, nttTokenAbi, "imageHash"),
  ]);
  await client.query(
    `insert into ntt_expansions
       (token_address, home_chain_id, spoke_chain_id, launch_salt, name, symbol, metadata_uri, image_hash)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (token_address) do nothing`,
    [
      args.token,
      context.chainId,
      otherNttChain(context.chainId),
      args.salt,
      name,
      symbol,
      metadataUri,
      imageHash,
    ],
  );
  // The launch log of the same transaction is indexed first, so the token row exists.
  await client.query(
    "update tokens set ntt_mode = true, updated_at = now() where chain_id = $1 and token_address = $2",
    [context.chainId, args.token],
  );
}

/** A graduated NTT token becomes claimable by the NTT keeper. */
export async function markNttGraduations(
  client: pg.PoolClient,
  curveLogs: readonly RpcLog[],
  chainId: number,
): Promise<void> {
  for (const log of curveLogs) {
    const decoded = tryDecode(curveAbi, log);
    if (decoded?.eventName !== "Graduated") continue;
    const { token } = decoded.args as unknown as { token: Address };
    await client.query(
      `update ntt_expansions set graduated = true, updated_at = now()
        where token_address = $1 and home_chain_id = $2 and not graduated`,
      [token, chainId],
    );
  }
}

/**
 * NttManager events of one batch: sends, redeems, queued transfers and pause changes. Returns the
 * tokens whose supply on this chain may have changed.
 */
export async function indexNttManagerLogs(
  client: pg.PoolClient,
  logs: readonly RpcLog[],
  context: NttWorkerContext,
): Promise<Address[]> {
  if (logs.length === 0) return [];
  const tokens = await tokensByManager(client, context.chainId);
  const touched = new Set<Address>();

  for (const transfer of pairSentTransfers(logs)) {
    const token = tokens.get(transfer.manager.toLowerCase());
    if (!token) continue;
    const [sender, sentAt] = await Promise.all([
      context.getTransactionSender(transfer.log.transactionHash),
      context.getBlockTimestamp(transfer.log.blockNumber),
    ]);
    await client.query(
      `insert into ntt_transfers
         (digest, token_address, source_chain_id, destination_chain_id, sender_address, recipient,
          amount, message_sequence, status, sent_transaction_hash, sent_block, sent_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, 'sent', $9, $10, $11)
       on conflict (digest) do update set
         source_chain_id = excluded.source_chain_id,
         destination_chain_id = excluded.destination_chain_id,
         sender_address = excluded.sender_address,
         recipient = excluded.recipient,
         amount = excluded.amount,
         message_sequence = excluded.message_sequence,
         sent_transaction_hash = excluded.sent_transaction_hash,
         sent_block = excluded.sent_block,
         sent_at = excluded.sent_at,
         updated_at = now()`,
      [
        transfer.digest,
        token,
        context.chainId,
        transfer.destinationChainId,
        sender,
        transfer.recipient,
        transfer.amount.toString(),
        transfer.sequence.toString(),
        transfer.log.transactionHash,
        transfer.log.blockNumber.toString(),
        sentAt,
      ],
    );
    touched.add(token);
  }

  for (const log of [...logs].sort(compareLogs)) {
    const decoded = tryDecode(nttManagerAbi, log);
    if (!decoded) continue;
    const token = tokens.get(log.address.toLowerCase());
    if (!token) continue;

    if (decoded.eventName === "TransferRedeemed") {
      await recordRedeem(client, log, (decoded.args as unknown as DigestArgs).digest, token, context);
      touched.add(token);
    } else if (decoded.eventName === "InboundTransferQueued") {
      await client.query(
        `insert into ntt_transfers (digest, token_address, destination_chain_id, status)
         values ($1, $2, $3, 'inbound-queued')
         on conflict (digest) do update set
           status = case when ntt_transfers.status = 'redeemed' then 'redeemed' else 'inbound-queued' end,
           destination_chain_id = excluded.destination_chain_id,
           updated_at = now()`,
        [(decoded.args as unknown as DigestArgs).digest, token, context.chainId],
      );
    } else if (decoded.eventName === "Paused" || decoded.eventName === "NotPaused") {
      await client.query(
        `update ntt_bridges set paused = $3, updated_block = $4, updated_at = now()
          where chain_id = $1 and token_address = $2 and updated_block <= $4`,
        [context.chainId, token, decoded.eventName === "Paused", log.blockNumber.toString()],
      );
    }
    await recordEvent({
      client,
      log,
      name: decoded.eventName,
      payload: decoded.args,
      chainId: context.chainId,
    });
  }
  return [...touched];
}

async function recordRedeem(
  client: pg.PoolClient,
  log: RpcLog,
  digest: Hex,
  token: Address,
  context: WorkerContext,
) {
  const redeemedAt = await context.getBlockTimestamp(log.blockNumber);
  await client.query(
    `insert into ntt_transfers
       (digest, token_address, destination_chain_id, status, redeemed_transaction_hash,
        redeemed_block, redeemed_at)
     values ($1, $2, $3, 'redeemed', $4, $5, $6)
     on conflict (digest) do update set
       status = 'redeemed',
       destination_chain_id = excluded.destination_chain_id,
       redeemed_transaction_hash = excluded.redeemed_transaction_hash,
       redeemed_block = excluded.redeemed_block,
       redeemed_at = excluded.redeemed_at,
       updated_at = now()`,
    [digest, token, context.chainId, log.transactionHash, log.blockNumber.toString(), redeemedAt],
  );
}

/** Supply of each touched NTT token on this chain, read once per batch. */
export async function refreshNttSupply(
  client: pg.PoolClient,
  tokens: readonly Address[],
  toBlock: bigint,
  context: WorkerContext,
): Promise<void> {
  for (const token of new Set(tokens)) {
    const supply = (await context.readContract(token, nttTokenAbi, "totalSupply")) as bigint;
    await client.query(
      `update ntt_bridges set total_supply = $3, updated_block = greatest(updated_block, $4),
              updated_at = now()
        where chain_id = $1 and token_address = $2`,
      [context.chainId, token, supply.toString(), toBlock.toString()],
    );
  }
}

async function tokensByManager(client: pg.PoolClient, chainId: number) {
  const result = await client.query(
    "select manager_address, token_address from ntt_bridges where chain_id = $1",
    [chainId],
  );
  return new Map<string, Address>(
    result.rows.map((row) => [
      String(row.manager_address).toLowerCase(),
      row.token_address as Address,
    ]),
  );
}

function compareLogs(left: RpcLog, right: RpcLog): number {
  if (left.blockNumber !== right.blockNumber) return left.blockNumber < right.blockNumber ? -1 : 1;
  return left.logIndex - right.logIndex;
}
