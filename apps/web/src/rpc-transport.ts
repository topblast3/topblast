import { fallback, http, type Transport } from "viem";

import { webNetworks } from "./network-state";

/**
 * Browser reads go through this site's /api/rpc/<chainId> proxy first and the chain's public
 * RPC second: some ISPs block the public RPC domains outright (Indonesia's Internet Positif
 * filter answers rpc.mainnet.chain.robinhood.com with its own block page), which made reads
 * such as a sell's allowance check fail with "Failed to fetch".
 */
export function readRpcUrl(rpcUrl: string): string {
  const chainId = chainIdForRpc(rpcUrl);
  if (chainId === null || typeof window === "undefined") return rpcUrl;
  return `${window.location.origin}/api/rpc/${chainId}`;
}

/** viem transport for read-only public clients: the proxy, then the public RPC. */
export function readTransport(rpcUrl: string): Transport {
  const proxied = readRpcUrl(rpcUrl);
  return proxied === rpcUrl ? http(rpcUrl) : fallback([http(proxied), http(rpcUrl)]);
}

function chainIdForRpc(rpcUrl: string): number | null {
  const wanted = rpcUrl.replace(/\/+$/u, "");
  const match = Object.values(webNetworks).find(
    (network) => network.rpcUrl.replace(/\/+$/u, "") === wanted,
  );
  return match ? match.chainId : null;
}
