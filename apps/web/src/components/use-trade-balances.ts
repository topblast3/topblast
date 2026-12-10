"use client";

import { useEffect, useState } from "react";
import { createPublicClient, erc20Abi } from "viem";
import { readTransport } from "../rpc-transport";

export interface TradeBalances {
  readonly eth: bigint | null;
  readonly token: bigint | null;
}

const empty: TradeBalances = { eth: null, token: null };

/** The connected wallet's ETH and token balances, re-read when `refreshKey` changes. */
export function useTradeBalances(
  rpcUrl: string,
  token: `0x${string}`,
  account: `0x${string}` | null,
  refreshKey: number,
): TradeBalances {
  const [balances, setBalances] = useState<TradeBalances>(empty);

  useEffect(() => {
    if (account === null) {
      setBalances(empty);
      return;
    }
    let cancelled = false;
    const client = createPublicClient({ transport: readTransport(rpcUrl) });
    void Promise.all([
      client.getBalance({ address: account }).catch(() => null),
      client
        .readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [account] })
        .catch(() => null),
    ]).then(([eth, tokenBalance]) => {
      if (!cancelled) setBalances({ eth, token: tokenBalance });
    });
    return () => {
      cancelled = true;
    };
  }, [rpcUrl, token, account, refreshKey]);

  return balances;
}
