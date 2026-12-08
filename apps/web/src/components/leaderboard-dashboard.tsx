"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { availableNetworks, nativeSymbol } from "../network-state";
import { graduationProgress, type TokenDetail } from "../token-detail-state";
import { formatMarketCap, marketCapFromRaised } from "../token-market-state";
import { ChainIcon, isElysiumChainId } from "./chain-badge";
import { TokenLogo } from "./token-logo";
import { useEthUsd } from "./use-eth-usd";

type ChainTab = "all" | "robinhood" | "elysium";
type BoardTab = "graduation" | "graduated" | "all";

export function LeaderboardDashboard() {
  const networks = useMemo(() => availableNetworks(), []);
  const ethUsd = useEthUsd();
  const [tokens, setTokens] = useState<readonly TokenDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [chainTab, setChainTab] = useState<ChainTab>("all");
  const [boardTab, setBoardTab] = useState<BoardTab>("graduation");

  useEffect(() => {
    const controller = new AbortController();
    const apiBase = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
    setLoading(true);
    void (async () => {
      try {
        const responses = await Promise.all(
          networks.map(async (net) => {
            const res = await fetch(`${apiBase}/v1/tokens?chainId=${net.chainId}&limit=100`, {
              headers: { accept: "application/json" },
              signal: controller.signal,
            });
            const json = (await res.json()) as { ok?: boolean; data?: readonly TokenDetail[] };
            return res.ok && json.ok && json.data ? json.data : [];
          }),
        );
        const byKey = new Map<string, TokenDetail>();
        for (const token of responses.flat()) {
          const key = token.ntt ? token.address.toLowerCase() : `${token.chainId}:${token.address.toLowerCase()}`;
          const existing = byKey.get(key);
          if (!existing || (token.ntt && token.ntt.homeChainId === token.chainId)) {
            byKey.set(key, token);
          }
        }
        if (!controller.signal.aborted) setTokens([...byKey.values()]);
      } catch {
        if (!controller.signal.aborted) setTokens([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [networks]);

  const chainFiltered = useMemo(() => {
    return tokens.filter((token) => {
      if (chainTab === "robinhood" && isElysiumChainId(token.chainId) && !token.ntt) return false;
      if (chainTab === "elysium" && !isElysiumChainId(token.chainId) && !token.ntt) return false;
      return true;
    });
  }, [chainTab, tokens]);

  const ranked = useMemo(() => {
    const list =
      boardTab === "graduated"
        ? chainFiltered.filter((t) => t.lifecycle === "graduated")
        : boardTab === "graduation"
          ? chainFiltered.filter((t) => t.lifecycle !== "graduated")
          : [...chainFiltered];
    return [...list].sort((a, b) => graduationProgress(b) - graduationProgress(a));
  }, [boardTab, chainFiltered]);

  const graduatedCount = chainFiltered.filter((t) => t.lifecycle === "graduated").length;
  const multichainCount = chainFiltered.filter((t) => Boolean(t.ntt)).length;

  return (
    <div className="rewards-shell">
      <div className="filter-bar" aria-label="Leaderboard filters">
        <div className="filter-folders" role="group" aria-label="Chain filter">
          {(
            [
              { value: "all", label: "All chains" },
              { value: "robinhood", label: "Robinhood", chain: "robinhood" as const },
              { value: "elysium", label: "Elysium", chain: "elysium" as const },
            ] as const
          ).map((item) => {
            const active = chainTab === item.value;
            return (
              <button
                key={item.value}
                type="button"
                className={active ? "filter-active filter-folder-btn" : "filter-folder-btn"}
                aria-pressed={active}
                onClick={() => setChainTab(item.value)}
              >
                {"chain" in item ? <ChainIcon chain={item.chain} size={15} /> : null}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
        <div className="filter-folders" role="group" aria-label="Ranking view">
          {(
            [
              { value: "graduation", label: "Closest to graduation" },
              { value: "graduated", label: "Graduated (v4 · Burned LP)" },
              { value: "all", label: "All launches" },
            ] as const
          ).map((item) => {
            const active = boardTab === item.value;
            return (
              <button
                key={item.value}
                type="button"
                className={active ? "filter-active" : undefined}
                aria-pressed={active}
                onClick={() => setBoardTab(item.value)}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <dl className="reward-summary-grid" aria-label="Leaderboard summary">
        <div>
          <dt>Total launches</dt>
          <dd>{loading ? "…" : String(chainFiltered.length)}</dd>
          <small>Verified across selected chain(s)</small>
        </div>
        <div>
          <dt>Graduated pools</dt>
          <dd>{loading ? "…" : String(graduatedCount)}</dd>
          <small>Uniswap v4 with burned LP NFT</small>
        </div>
        <div>
          <dt>Multichain (NTT)</dt>
          <dd>{loading ? "…" : String(multichainCount)}</dd>
          <small>Robinhood Chain + Elysium</small>
        </div>
      </dl>

      {loading ? (
        <div className="status-loading" aria-busy="true">
          <span className="spinner" />
          <p>Loading leaderboard…</p>
        </div>
      ) : ranked.length === 0 ? (
        <section className="data-panel reward-empty">
          <h2>No tokens in this ranking yet</h2>
          <p>Launch or trade a token on Robinhood Chain or Elysium to appear here.</p>
          <div className="buyback-actions">
            <Link className="button" href="/launch">
              Launch a token
            </Link>
            <Link className="button button-secondary" href="/explore">
              Explore tokens
            </Link>
          </div>
        </section>
      ) : (
        <section className="data-panel rewards-token-panel">
          <div className="contract-table-wrap">
            <table className="contract-table leaderboard-table">
              <caption className="sr-only">Topblast token leaderboard</caption>
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col">Token</th>
                  <th scope="col">Status</th>
                  <th scope="col">Graduation</th>
                  <th scope="col">Market cap</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((token, index) => {
                  const progress = graduationProgress(token);
                  const mcWei = marketCapFromRaised(token.chainId, token.nativeRaised);
                  const symbol = nativeSymbol(token.chainId);
                  return (
                    <tr key={`${token.chainId}-${token.address}`}>
                      <td>#{index + 1}</td>
                      <td>
                        <Link
                          className="leaderboard-token-link"
                          href={`/token/${token.address}?chainId=${token.chainId}`}
                        >
                          <TokenLogo
                            metadataUri={token.metadataUri}
                            symbol={token.symbol}
                            chainId={token.chainId}
                            multichain={Boolean(token.ntt)}
                          />
                          <span>
                            <strong>{token.name}</strong>
                            <small>${token.symbol}</small>
                          </span>
                        </Link>
                      </td>
                      <td>
                        <span className={`lifecycle lifecycle-${token.lifecycle}`}>
                          {token.lifecycle}
                        </span>
                      </td>
                      <td>{progress.toFixed(1)}%</td>
                      <td>{mcWei === null ? "—" : formatMarketCap(mcWei, ethUsd, symbol)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
