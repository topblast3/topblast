import factoryAbi from "@topblast/contracts/abi/TopBlastLaunchFactory.json" with { type: "json" };
import tokenAbi from "@topblast/contracts/abi/TopBlastToken.json" with { type: "json" };
import curveAbi from "@topblast/contracts/abi/TopBlastCurve.json" with { type: "json" };
import type pg from "pg";
import { zeroAddress, type Address } from "viem";

import { recordEvent, tryDecode, type RpcLog, type WorkerContext } from "./worker-events.js";

export function extractLaunchedCurve(log: RpcLog): Address | null {
  const decoded = tryDecode(factoryAbi, log);
  if (decoded?.eventName !== "TokenLaunched") return null;
  const args = decoded.args as unknown as { curve?: Address };
  return args.curve ?? null;
}

export async function indexLaunchLog(
  client: pg.PoolClient,
  log: RpcLog,
  context: WorkerContext,
): Promise<void> {
  const decoded = tryDecode(factoryAbi, log);
  if (decoded?.eventName !== "TokenLaunched") return;

  const args = decoded.args as unknown as {
    token: Address;
    curve: Address;
    creator: Address;
    symbol: string;
  };
  const meta = await loadLaunchMetadata(args.token, args.curve, log.blockNumber, context);
  await insertLaunchedToken({ client, log, args, meta, chainId: context.chainId });
  await recordEvent({
    client,
    log,
    name: decoded.eventName,
    payload: decoded.args,
    chainId: context.chainId,
  });
}

async function loadLaunchMetadata(
  token: Address,
  curve: Address,
  blockNumber: bigint,
  context: WorkerContext,
) {
  const [
    name,
    metadataUri,
    metadataHash,
    imageHash,
    feeRecipient,
    quote,
    creatorFeeBps,
    launchedAt,
  ] = await Promise.all([
    context.readContract(token, tokenAbi, "name"),
    context.readContract(token, tokenAbi, "metadataURI"),
    context.readContract(token, tokenAbi, "metadataHash"),
    context.readContract(token, tokenAbi, "imageHash"),
    context.readContract(curve, curveAbi, "feeRecipient"),
    context.readContract(curve, curveAbi, "quote"),
    context.readContract(curve, curveAbi, "creatorFeeBps"),
    context.getBlockTimestamp(blockNumber),
  ]);
  return {
    name,
    metadataUri,
    metadataHash,
    imageHash,
    feeRecipient,
    quote,
    creatorFeeBps,
    launchedAt,
  };
}

async function insertLaunchedToken(input: {
  client: pg.PoolClient;
  log: RpcLog;
  args: { token: Address; curve: Address; creator: Address; symbol: string };
  meta: Awaited<ReturnType<typeof loadLaunchMetadata>>;
  chainId: number;
}) {
  const { client, log, args, meta, chainId } = input;
  await client.query(
    `insert into tokens
       (chain_id, token_address, curve_address, creator_address, fee_recipient, quote_address,
        name, symbol, metadata_uri, metadata_hash, image_hash, creator_fee_bps, launch_block,
        launch_transaction_hash, launched_at, lifecycle_status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'active')
     on conflict (chain_id, token_address) do nothing`,
    [
      chainId,
      args.token,
      args.curve,
      args.creator,
      meta.feeRecipient,
      meta.quote === zeroAddress ? null : meta.quote,
      meta.name,
      args.symbol,
      meta.metadataUri,
      meta.metadataHash,
      meta.imageHash,
      Number(meta.creatorFeeBps),
      log.blockNumber.toString(),
      log.transactionHash,
      meta.launchedAt,
    ],
  );
}
