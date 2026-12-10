import { networkByChainId } from "../../../../network-state";

/**
 * Read-only JSON-RPC proxy for the browser. Some ISPs block the chains' public RPC domains
 * (Indonesia's Internet Positif filter answers rpc.mainnet.chain.robinhood.com with its own
 * block page and certificate), so pages read the chain through this route instead. The
 * upstream is TOPBLAST_WEB_RPC_URL_<chainId> when set (server-only, may hold a provider key),
 * else the network's public RPC. Only read methods are forwarded; transactions are always
 * sent by the visitor's wallet, never through here.
 */
const allowedMethods = new Set([
  "eth_blockNumber",
  "eth_call",
  "eth_chainId",
  "eth_estimateGas",
  "eth_feeHistory",
  "eth_gasPrice",
  "eth_getBalance",
  "eth_getBlockByNumber",
  "eth_getCode",
  "eth_getLogs",
  "eth_getStorageAt",
  "eth_getTransactionByHash",
  "eth_getTransactionCount",
  "eth_getTransactionReceipt",
  "eth_maxPriorityFeePerGas",
  "net_version",
]);
const maxBodyBytes = 64 * 1_024;
const maxBatch = 50;
/** Widest eth_getLogs span forwarded, so one request cannot scan the whole chain. */
const maxLogSpan = 500_000n;
const upstreamTimeoutMs = 15_000;

interface RpcRequest {
  readonly jsonrpc?: unknown;
  readonly id?: unknown;
  readonly method?: unknown;
  readonly params?: unknown;
}

export async function POST(request: Request): Promise<Response> {
  const chainId = Number(new URL(request.url).pathname.split("/").filter(Boolean).at(-1));
  const network = Number.isSafeInteger(chainId) ? networkByChainId(chainId) : null;
  if (network === null) return rpcError(null, -32_602, "Unsupported chain", 404);

  const text = await request.text();
  if (text.length > maxBodyBytes) return rpcError(null, -32_600, "Request too large", 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return rpcError(null, -32_700, "Parse error", 400);
  }
  const calls = Array.isArray(body) ? (body as RpcRequest[]) : [body as RpcRequest];
  if (calls.length === 0 || calls.length > maxBatch) {
    return rpcError(null, -32_600, "Invalid batch size", 400);
  }
  for (const call of calls) {
    const refusal = refuse(call);
    if (refusal !== null) return rpcError(call?.id ?? null, -32_601, refusal, 400);
  }

  const upstream =
    process.env[`TOPBLAST_WEB_RPC_URL_${network.chainId}`]?.trim() || network.rpcUrl;
  try {
    const response = await fetch(upstream, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: text,
      cache: "no-store",
      signal: AbortSignal.timeout(upstreamTimeoutMs),
    });
    return new Response(await response.text(), {
      status: response.status,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  } catch (error) {
    console.error("Topblast RPC proxy upstream failed", { chainId, error });
    return rpcError(null, -32_603, "Upstream RPC unavailable", 502);
  }
}

function refuse(call: RpcRequest): string | null {
  if (typeof call !== "object" || call === null || typeof call.method !== "string") {
    return "Invalid request";
  }
  if (!allowedMethods.has(call.method)) return `Method ${call.method} is not allowed`;
  if (call.method === "eth_getLogs") return refuseLogs(call.params);
  return null;
}

function refuseLogs(params: unknown): string | null {
  const filter = Array.isArray(params) ? (params[0] as Record<string, unknown> | undefined) : undefined;
  if (!filter || typeof filter !== "object") return "Invalid eth_getLogs filter";
  if (typeof filter.blockHash === "string") return null;
  const from = blockNumber(filter.fromBlock);
  const to = blockNumber(filter.toBlock);
  if (from === null || to === null) return "eth_getLogs needs numeric fromBlock and toBlock";
  return to - from > maxLogSpan ? "eth_getLogs block range is too wide" : null;
}

function blockNumber(value: unknown): bigint | null {
  return typeof value === "string" && /^0x[0-9a-fA-F]+$/u.test(value) ? BigInt(value) : null;
}

function rpcError(id: unknown, code: number, message: string, status: number): Response {
  return Response.json(
    { jsonrpc: "2.0", id: id ?? null, error: { code, message } },
    { status, headers: { "cache-control": "no-store" } },
  );
}
