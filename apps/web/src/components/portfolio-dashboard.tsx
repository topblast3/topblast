"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createPublicClient, parseAbi } from "viem";
import { readTransport } from "../rpc-transport";

import { availableNetworks, networkByChainId } from "../network-state";
import type { TokenDetail } from "../token-detail-state";
import { formatTokenAmount } from "../token-market-state";
import { shortAccount } from "../wallet-state";
import { ChainIcon } from "./chain-badge";
import { TokenLogo } from "./token-logo";
import { useWallet } from "./wallet-provider";

const erc20Abi = parseAbi(["function balanceOf(address owner) view returns (uint256)"]);

interface HoldingItem {
  readonly token: TokenDetail;
  readonly chainId: number;
  readonly balanceWei: bigint;
}

export function PortfolioDashboard() {
  const { state, connect } = useWallet();
  const networks = useMemo(() => availableNetworks(), []);
  const [loading, setLoading] = useState(false);
  const [holdings, setHoldings] = useState<readonly HoldingItem[]>([]);
  const [launched, setLaunched] = useState<readonly TokenDetail[]>([]);

  const account = state.status === "connected" ? state.snapshot.account : null;

  useEffect(() => {
    if (!account) {
      setHoldings([]);
      setLaunched([]);
      return;
    }
    const controller = new AbortController();
    const apiBase = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
    setLoading(true);

    void (async () => {
      try {
        const allByChain = await Promise.all(
          networks.map(async (net) => {
            const res = await fetch(`${apiBase}/v1/tokens?chainId=${net.chainId}&limit=100`, {
              headers: { accept: "application/json" },
              cache: "no-store",
              signal: controller.signal,
            });
            const json = (await res.json()) as { ok?: boolean; data?: readonly TokenDetail[] };
            return res.ok && json.ok && json.data ? json.data : [];
          }),
        );
        const allTokens = allByChain.flat();
        const created = allTokens.filter(
          (token) => token.creator.toLowerCase() === account.toLowerCase(),
        );

        const clients = new Map(
          networks.map((net) => [net.chainId, createPublicClient({ transport: readTransport(net.rpcUrl) })]),
        );

        const checks: Promise<HoldingItem | null>[] = [];
        const seen = new Set<string>();
        for (const token of allTokens) {
          const targetChains = token.ntt?.status === "live"
            ? [token.ntt.homeChainId, token.ntt.spokeChainId]
            : [token.chainId];
          for (const cid of targetChains) {
            const key = `${cid}:${token.address.toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const client = clients.get(cid);
            if (!client) continue;
            checks.push(
              client
                .readContract({
                  address: token.address,
                  abi: erc20Abi,
                  functionName: "balanceOf",
                  args: [account],
                })
                .then((balanceWei) =>
                  balanceWei > 0n ? { token, chainId: cid, balanceWei } : null,
                )
                .catch(() => null),
            );
          }
        }

        const resolved = (await Promise.all(checks)).filter(
          (item): item is HoldingItem => item !== null,
        );
        if (!controller.signal.aborted) {
          setHoldings(resolved);
          setLaunched(created);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [account, networks]);

  if (state.status === "loading" || state.status === "connecting") {
    return (
      <div className="status-loading" aria-busy="true">
        <span className="spinner" />
        <p>{state.status === "connecting" ? "Waiting for wallet approval…" : "Checking wallet…"}</p>
      </div>
    );
  }

  if (state.status === "unsupported") {
    return (
      <div className="rewards-connect-state" role="status">
        <span className="state-icon" aria-hidden="true">
          ◎
        </span>
        <div>
          <h2>EVM wallet not found</h2>
          <p>Install an EVM-compatible browser wallet to view your Topblast portfolio.</p>
        </div>
      </div>
    );
  }

  if (state.status === "disconnected" || state.status === "error" || !account) {
    return (
      <div className="rewards-connect-state" role="status">
        <span className="state-icon" aria-hidden="true">
          ◎
        </span>
        <div>
          <h2>Wallet connection required</h2>
          <p>
            Connect your wallet to see your Topblast token balances and launches across Robinhood
            Chain and Elysium.
          </p>
        </div>
        <button className="button" type="button" onClick={() => void connect()}>
          Connect wallet
        </button>
      </div>
    );
  }

  return (
    <div className="rewards-shell">
      <dl className="reward-summary-grid" aria-label="Portfolio summary">
        <div>
          <dt>Connected wallet</dt>
          <dd>{shortAccount(account)}</dd>
          <small>Scanned across Robinhood Chain &amp; Elysium</small>
        </div>
        <div>
          <dt>Held tokens</dt>
          <dd>{loading ? "…" : String(holdings.length)}</dd>
          <small>Non-zero Topblast balances</small>
        </div>
        <div>
          <dt>Tokens launched</dt>
          <dd>{loading ? "…" : String(launched.length)}</dd>
          <small>Created by this wallet</small>
        </div>
      </dl>

      <div className="rewards-panels">
        <section className="data-panel rewards-token-panel">
          <h2>Holdings ({holdings.length})</h2>
          {loading ? (
            <p className="buyback-panel-copy">Reading onchain balances across both chains…</p>
          ) : holdings.length === 0 ? (
            <div className="reward-empty-inline">
              <p className="buyback-panel-copy">
                No Topblast token balances found for this wallet yet.
              </p>
              <Link className="button button-secondary reward-empty-action" href="/explore">
                Explore tokens
              </Link>
            </div>
          ) : (
            <ul className="rewards-token-list">
              {holdings.map((item) => {
                const net = networkByChainId(item.chainId);
                return (
                  <li key={`${item.chainId}-${item.token.address}`}>
                    <Link href={`/token/${item.token.address}?chainId=${item.chainId}`}>
                      <span className="rewards-token-identity">
                        <TokenLogo
                          metadataUri={item.token.metadataUri}
                          symbol={item.token.symbol}
                          chainId={item.chainId}
                          multichain={Boolean(item.token.ntt)}
                        />
                        <span>
                          <strong>{item.token.name}</strong>
                          <small>
                            ${item.token.symbol} · {net?.shortName ?? `Chain ${item.chainId}`}
                          </small>
                        </span>
                      </span>
                      <span className="portfolio-balance">
                        <strong>{formatTokenAmount(item.balanceWei)}</strong>
                        <small>${item.token.symbol}</small>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="data-panel rewards-token-panel">
          <h2>Launched by you ({launched.length})</h2>
          {loading ? (
            <p className="buyback-panel-copy">Loading launches…</p>
          ) : launched.length === 0 ? (
            <div className="reward-empty-inline">
              <p className="buyback-panel-copy">You haven&apos;t launched a Topblast token yet.</p>
              <Link className="button button-secondary reward-empty-action" href="/launch">
                Launch a token
              </Link>
            </div>
          ) : (
            <ul className="rewards-token-list">
              {launched.map((token) => {
                const net = networkByChainId(token.chainId);
                return (
                  <li key={`${token.chainId}-${token.address}`}>
                    <Link href={`/token/${token.address}?chainId=${token.chainId}`}>
                      <span className="rewards-token-identity">
                        <TokenLogo
                          metadataUri={token.metadataUri}
                          symbol={token.symbol}
                          chainId={token.chainId}
                          multichain={Boolean(token.ntt)}
                        />
                        <span>
                          <strong>{token.name}</strong>
                          <small className="portfolio-chain-inline">
                            {net ? <ChainIcon chain={net.chain} size={13} /> : null}
                            <span>${token.symbol}</span>
                          </small>
                        </span>
                      </span>
                      <span className={`lifecycle lifecycle-${token.lifecycle}`}>
                        {token.lifecycle}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
