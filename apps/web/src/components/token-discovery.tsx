"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { failed, loading, presentTokenList, type AsyncState, type TokenListItem } from "../index";
import { marketCapPoints, type ChartTrade } from "../token-chart-state";
import { graduationProgress, type TokenDetail } from "../token-detail-state";
import { formatEth, formatMarketCap, marketCapFromRaised } from "../token-market-state";
import { useNetwork } from "./network-provider";
import { CopyAddress } from "./copy-address";
import { TokenLogo } from "./token-logo";
import { useEthUsd } from "./use-eth-usd";

interface TokenApiResponse {
  readonly ok: boolean;
  readonly data?: readonly TokenDetail[];
  readonly error?: {
    readonly message?: string;
    readonly retryable?: boolean;
    readonly requestId?: string;
  };
}

interface ListTrade extends ChartTrade {
  readonly token: `0x${string}`;
}

interface TokenActivity {
  readonly trades: readonly ChartTrade[];
  readonly volume24hWei: bigint;
  readonly trades24h: number;
}

export type TokenStatusFilter = "all" | TokenListItem["lifecycle"];
export type TokenSort = "trending" | "newest" | "graduation";

export interface TokenDiscoveryFilters {
  readonly status: TokenStatusFilter;
  readonly sort: TokenSort;
  readonly query: string;
}

const defaultFilters: TokenDiscoveryFilters = { status: "all", sort: "newest", query: "" };
/** Recent trades read once for every card (sparkline, 24h volume, trending order). */
const recentTradeLimit = 1_000;
const dayMs = 24 * 60 * 60 * 1_000;

export function TokenDiscovery({
  limit,
  filters = defaultFilters,
}: Readonly<{ limit: number; filters?: TokenDiscoveryFilters }>) {
  const { network } = useNetwork();
  const ethUsd = useEthUsd();
  const [state, setState] = useState<AsyncState<readonly TokenListItem[]>>({ status: "idle" });
  const [activity, setActivity] = useState<ReadonlyMap<string, TokenActivity> | null>(null);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      setState(loading());
      try {
        const response = await fetch(tokenEndpoint(limit, network.chainId), {
          headers: { accept: "application/json" },
          signal: signal ?? null,
        });
        const payload = (await response.json()) as TokenApiResponse;
        if (!response.ok || !payload.ok || !payload.data) {
          console.error("Topblast token discovery was rejected", {
            message: payload.error?.message ?? "Tokens could not be loaded.",
            requestId: payload.error?.requestId ?? response.headers.get("x-request-id"),
          });
          setState(
            failed(payload.error?.message ?? "Tokens could not be loaded. Please try again", {
              retryable: payload.error?.retryable ?? true,
              requestId: payload.error?.requestId ?? response.headers.get("x-request-id"),
            }),
          );
          return;
        }
        setState({ status: "success", data: payload.data.map(tokenListItem) });
      } catch (error) {
        if (signal?.aborted) return;
        console.error("Topblast token discovery request failed", error);
        setState(failed("Topblast could not be reached. Check your connection and try again"));
      }
    },
    [limit, network.chainId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    setActivity(null);
    void (async () => {
      try {
        const response = await fetch(tradesEndpoint(network.chainId), {
          headers: { accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json()) as { ok?: boolean; data?: readonly ListTrade[] };
        if (!response.ok || !payload.ok || !payload.data) return;
        setActivity(groupActivity(payload.data));
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Topblast recent trades request failed", error);
      }
    })();
    return () => controller.abort();
  }, [network.chainId]);

  const view = presentTokenList(state);
  const items = view.kind === "content" ? applyFilters(view.items, filters, activity) : [];
  if (view.kind === "loading") return <TokenLoading />;
  if (view.kind === "empty" || view.kind === "error") return null;
  if (items.length === 0) {
    return <p className="token-grid-empty">No tokens match these filters.</p>;
  }
  return (
    <div className="token-grid">
      {items.map((token) => {
        const tokenActivity = activity?.get(token.address.toLowerCase());
        return (
          <Link className="token-card" href={`/token/${token.address}`} key={token.address}>
            <div className="token-card-heading">
              <TokenLogo metadataUri={token.metadataUri} symbol={token.symbol} />
              <div>
                <h3>{token.name}</h3>
                <p>${token.symbol}</p>
              </div>
              <span className={`lifecycle lifecycle-${token.lifecycle}`}>
                {label(token.lifecycle)}
              </span>
            </div>
            <p className="token-card-contract">
              <span>CA</span>
              <CopyAddress address={token.address} truncate />
            </p>
            <Sparkline
              trades={tokenActivity?.trades ?? []}
              marketCapWei={token.marketCapWei ?? null}
              loading={activity === null}
            />
            <dl className="token-card-stats">
              <div>
                <dt>Market cap</dt>
                <dd
                  title={
                    token.marketCapWei === null || token.marketCapWei === undefined
                      ? undefined
                      : formatEth(token.marketCapWei)
                  }
                >
                  {token.marketCapWei === null || token.marketCapWei === undefined
                    ? "—"
                    : formatMarketCap(token.marketCapWei, ethUsd)}
                </dd>
              </div>
              <div>
                <dt>Volume 24h</dt>
                <dd>{activity === null ? "…" : formatEth(tokenActivity?.volume24hWei ?? 0n)}</dd>
              </div>
            </dl>
            <div className="progress-copy">
              <span>Graduation progress</span>
              <strong>{token.graduationProgressPercent.toFixed(1)}%</strong>
            </div>
            <div
              className="progress-track"
              role="progressbar"
              aria-label={`${token.name} graduation progress`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={token.graduationProgressPercent}
            >
              <span style={{ width: `${token.graduationProgressPercent}%` }} />
            </div>
          </Link>
        );
      })}
    </div>
  );
}

/** Small market cap line drawn from the token's recent trades. */
function Sparkline({
  trades,
  marketCapWei,
  loading: isLoading,
}: Readonly<{ trades: readonly ChartTrade[]; marketCapWei: bigint | null; loading: boolean }>) {
  const width = 300;
  const height = 72;
  const path = useMemo(() => {
    const points = marketCapPoints(trades).map((point) => point.value);
    const current = marketCapWei === null ? null : Number(marketCapWei) / 1e18;
    if (current !== null && current > 0) points.push(current);
    if (points.length === 0) return null;
    if (points.length === 1) points.unshift(points[0] as number);
    const min = Math.min(...points);
    const max = Math.max(...points);
    const range = max - min || max || 1;
    const pad = 6;
    const coordinates = points.map((value, index) => {
      const x = (index / (points.length - 1)) * width;
      const y = max === min ? height / 2 : pad + (1 - (value - min) / range) * (height - pad * 2);
      return [x, y] as const;
    });
    const line = coordinates
      .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`)
      .join(" ");
    return { line, area: `${line} L${width} ${height} L0 ${height} Z` };
  }, [trades, marketCapWei]);

  return (
    <div className={`token-sparkline${isLoading ? " token-sparkline-loading" : ""}`} aria-hidden="true">
      {path ? (
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
          <path className="token-sparkline-area" d={path.area} />
          <path className="token-sparkline-line" d={path.line} vectorEffect="non-scaling-stroke" />
        </svg>
      ) : null}
    </div>
  );
}

function groupActivity(trades: readonly ListTrade[]): ReadonlyMap<string, TokenActivity> {
  const since = Date.now() - dayMs;
  const grouped = new Map<string, { trades: ChartTrade[]; volume24hWei: bigint; trades24h: number }>();
  for (const trade of trades) {
    if (typeof trade.token !== "string") continue;
    const key = trade.token.toLowerCase();
    const entry = grouped.get(key) ?? { trades: [], volume24hWei: 0n, trades24h: 0 };
    entry.trades.push(trade);
    if (new Date(trade.blockTimestamp).getTime() >= since && /^\d+$/u.test(trade.nativeAmount)) {
      entry.volume24hWei += BigInt(trade.nativeAmount);
      entry.trades24h += 1;
    }
    grouped.set(key, entry);
  }
  return grouped;
}

function applyFilters(
  items: readonly TokenListItem[],
  filters: TokenDiscoveryFilters,
  activity: ReadonlyMap<string, TokenActivity> | null,
): readonly TokenListItem[] {
  const query = filters.query.trim().toLowerCase();
  const filtered = items.filter((item) => {
    if (filters.status !== "all" && item.lifecycle !== filters.status) return false;
    if (!query) return true;
    return (
      item.name.toLowerCase().includes(query) ||
      item.symbol.toLowerCase().includes(query) ||
      item.address.toLowerCase().includes(query)
    );
  });
  // The API already returns newest launches first.
  if (filters.sort === "newest") return filtered;
  const ranked = filtered.map((item, index) => ({ item, index }));
  if (filters.sort === "graduation") {
    ranked.sort(
      (left, right) =>
        right.item.graduationProgressPercent - left.item.graduationProgressPercent ||
        left.index - right.index,
    );
  } else {
    const score = (item: TokenListItem) => activity?.get(item.address.toLowerCase());
    ranked.sort((left, right) => {
      const a = score(left.item);
      const b = score(right.item);
      const volume = (b?.volume24hWei ?? 0n) - (a?.volume24hWei ?? 0n);
      if (volume !== 0n) return volume > 0n ? 1 : -1;
      return (b?.trades24h ?? 0) - (a?.trades24h ?? 0) || left.index - right.index;
    });
  }
  return ranked.map(({ item }) => item);
}

function tokenListItem(token: TokenDetail): TokenListItem {
  return {
    address: token.address,
    name: token.name,
    symbol: token.symbol,
    metadataUri: token.metadataUri ?? null,
    lifecycle: token.lifecycle,
    graduationProgressPercent: graduationProgress(token),
    marketCapWei: marketCapFromRaised(token.chainId, token.nativeRaised),
  };
}

function TokenLoading() {
  return (
    <div className="token-grid" aria-busy="true" aria-label="Loading tokens">
      {[0, 1, 2].map((item) => (
        <div className="token-card token-skeleton" key={item} aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

function apiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
}

function tokenEndpoint(limit: number, chainId: number): string {
  return `${apiBaseUrl()}/v1/tokens?chainId=${chainId}&limit=${limit}`;
}

function tradesEndpoint(chainId: number): string {
  return `${apiBaseUrl()}/v1/market/trades?chainId=${chainId}&limit=${recentTradeLimit}`;
}

function label(lifecycle: TokenListItem["lifecycle"]): string {
  if (lifecycle === "graduated") return "Graduated";
  if (lifecycle === "graduating") return "Graduating";
  if (lifecycle === "failed") return "Graduation failed";
  return "Bonding curve";
}
