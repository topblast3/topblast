"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { failed, loading, presentTokenList, type AsyncState, type TokenListItem } from "../index";
import { availableNetworks, nativeSymbol, type NativeSymbol } from "../network-state";
import { marketCapPoints, type ChartTrade } from "../token-chart-state";
import { graduationProgress, type TokenDetail } from "../token-detail-state";
import { formatEth, formatMarketCap, marketCapFromRaised } from "../token-market-state";
import { isElysiumChainId } from "./chain-badge";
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
  readonly chainId: number;
  readonly token: `0x${string}`;
}

interface TokenActivity {
  readonly trades: readonly ChartTrade[];
  readonly volume24hWei: bigint;
  readonly trades24h: number;
  /** Volume of the 24 hours ending at the latest trade, kept when the last day was quiet. */
  readonly lastActiveVolumeWei: bigint;
  readonly lastTradeAt: number | null;
}

export type TokenStatusFilter = "all" | TokenListItem["lifecycle"];
export type TokenSort = "trending" | "newest" | "graduation";
/** NTT Mode: every token, multichain (Robinhood + Elysium) only, or single-chain only. */
export type TokenChainFilter = "all" | "multichain" | "single";
export type TokenNetworkFilter = "all" | "robinhood" | "elysium";

export interface TokenDiscoveryFilters {
  readonly network?: TokenNetworkFilter;
  readonly status: TokenStatusFilter;
  readonly sort: TokenSort;
  readonly query: string;
  readonly chains?: TokenChainFilter;
}

const defaultFilters: TokenDiscoveryFilters = { network: "all", status: "all", sort: "newest", query: "" };
/** Trades read per card (sparkline, 24h volume, trending order). The API allows at most 100. */
const recentTradeLimit = 100;
const dayMs = 24 * 60 * 60 * 1_000;

export function TokenDiscovery({
  limit,
  filters = defaultFilters,
}: Readonly<{ limit: number; filters?: TokenDiscoveryFilters }>) {
  const networks = useMemo(() => availableNetworks(), []);
  const ethUsd = useEthUsd();
  const [state, setState] = useState<AsyncState<readonly TokenListItem[]>>({ status: "idle" });
  const [activity, setActivity] = useState<ReadonlyMap<string, TokenActivity> | null>(null);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      setState(loading());
      try {
        const responses = await Promise.all(
          networks.map(async (net) => {
            const response = await fetch(tokenEndpoint(limit, net.chainId), {
              headers: { accept: "application/json" },
              signal: signal ?? null,
            });
            const payload = (await response.json()) as TokenApiResponse;
            return { response, payload };
          }),
        );
        const successful = responses.filter(({ response, payload }) => response.ok && payload.ok && payload.data);
        if (successful.length === 0) {
          const first = responses[0];
          console.error("Topblast token discovery was rejected", {
            message: first?.payload.error?.message ?? "Tokens could not be loaded.",
            requestId:
              first?.payload.error?.requestId ?? first?.response.headers.get("x-request-id"),
          });
          setState(
            failed(first?.payload.error?.message ?? "Tokens could not be loaded. Please try again", {
              retryable: first?.payload.error?.retryable ?? true,
              requestId:
                first?.payload.error?.requestId ?? first?.response.headers.get("x-request-id") ?? null,
            }),
          );
          return;
        }
        const merged = mergeTokenLists(successful.flatMap(({ payload }) => payload.data ?? []));
        setState({ status: "success", data: merged.map(tokenListItem) });
      } catch (error) {
        if (signal?.aborted) return;
        console.error("Topblast token discovery request failed", error);
        setState(failed("Topblast could not be reached. Check your connection and try again"));
      }
    },
    [limit, networks],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const tokenKeys =
    state.status === "success"
      ? state.data.map((item) => `${item.chainId}:${item.address}`).join(",")
      : "";
  useEffect(() => {
    const controller = new AbortController();
    setActivity(null);
    if (!tokenKeys) return () => controller.abort();
    void (async () => {
      const entries = tokenKeys.split(",").map((entry) => {
        const [chainPart, address] = entry.split(":");
        return { chainId: Number(chainPart), address: address as `0x${string}` };
      });
      const results = await Promise.all(
        entries.map(async ({ chainId, address }) => {
          try {
            const response = await fetch(tradesEndpoint(chainId, address), {
              headers: { accept: "application/json" },
              cache: "no-store",
              signal: controller.signal,
            });
            const payload = (await response.json()) as { ok?: boolean; data?: readonly ListTrade[] };
            if (!response.ok || !payload.ok || !payload.data) {
              console.error("Topblast token trades were rejected", {
                chainId,
                token: address,
                status: response.status,
              });
              return [] as const;
            }
            return payload.data.map((trade) => ({
              ...trade,
              chainId,
              token: trade.token ?? address,
            }));
          } catch (error) {
            if (!controller.signal.aborted) console.error("Topblast token trades request failed", error);
            return [] as const;
          }
        }),
      );
      if (controller.signal.aborted) return;
      setActivity(groupActivity(results.flat()));
    })();
    return () => controller.abort();
  }, [tokenKeys]);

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
        const tokenActivity = activity?.get(activityKey(token.chainId, token.address));
        const symbol = nativeSymbol(token.chainId);
        return (
          <Link
            className="token-card"
            href={`/token/${token.address}?chainId=${token.chainId}`}
            key={`${token.chainId}-${token.address}`}
          >
            <div className="token-card-heading">
              <TokenLogo
                metadataUri={token.metadataUri}
                symbol={token.symbol}
                chainId={token.chainId}
                multichain={Boolean(token.ntt)}
              />
              <div>
                <h3>{token.name}</h3>
                <p>
                  ${token.symbol}
                  {token.ntt ? (
                    <span className="multichain-badge" title="Same contract address on Robinhood and Elysium">
                      Multichain
                    </span>
                  ) : null}
                </p>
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
                      : formatEth(token.marketCapWei, symbol)
                  }
                >
                  {token.marketCapWei === null || token.marketCapWei === undefined
                    ? "—"
                    : formatMarketCap(token.marketCapWei, ethUsd, symbol)}
                </dd>
              </div>
              <VolumeStat activity={tokenActivity} loading={activity === null} symbol={symbol} />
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

/** 24h volume; when the last day was quiet it keeps showing the last active day's volume. */
function VolumeStat({
  activity,
  loading: isLoading,
  symbol,
}: Readonly<{ activity: TokenActivity | undefined; loading: boolean; symbol: NativeSymbol }>) {
  if (isLoading) {
    return (
      <div>
        <dt>Volume 24h</dt>
        <dd>…</dd>
      </div>
    );
  }
  if (!activity || activity.lastTradeAt === null) {
    return (
      <div>
        <dt>Volume 24h</dt>
        <dd>{formatEth(0n, symbol)}</dd>
      </div>
    );
  }
  if (activity.trades24h > 0) {
    return (
      <div>
        <dt>Volume 24h</dt>
        <dd title={`${activity.trades24h} trades in the last 24 hours`}>{formatEth(activity.volume24hWei, symbol)}</dd>
      </div>
    );
  }
  const lastTrade = new Date(activity.lastTradeAt);
  return (
    <div>
      <dt>Volume · last active 24h</dt>
      <dd title={`No trades in the last 24 hours. Last trade ${lastTrade.toLocaleString()}`}>
        {formatEth(activity.lastActiveVolumeWei, symbol)}
      </dd>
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

function activityKey(chainId: number, address: string): string {
  return `${chainId}:${address.toLowerCase()}`;
}

function mergeTokenLists(tokens: readonly TokenDetail[]): readonly TokenDetail[] {
  const byKey = new Map<string, TokenDetail>();
  for (const token of tokens) {
    const key = token.ntt ? token.address.toLowerCase() : activityKey(token.chainId, token.address);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, token);
      continue;
    }
    if (token.ntt && token.ntt.homeChainId === token.chainId) {
      byKey.set(key, token);
    }
  }
  return [...byKey.values()];
}

function groupActivity(trades: readonly ListTrade[]): ReadonlyMap<string, TokenActivity> {
  const byToken = new Map<string, ListTrade[]>();
  for (const trade of trades) {
    if (typeof trade.token !== "string") continue;
    const key = activityKey(trade.chainId, trade.token);
    const list = byToken.get(key) ?? [];
    list.push(trade);
    byToken.set(key, list);
  }
  const since = Date.now() - dayMs;
  const grouped = new Map<string, TokenActivity>();
  for (const [key, list] of byToken) {
    const times = list.map((trade) => new Date(trade.blockTimestamp).getTime());
    const valid = times.filter((time) => Number.isFinite(time));
    const lastTradeAt = valid.length > 0 ? Math.max(...valid) : null;
    let volume24hWei = 0n;
    let trades24h = 0;
    let lastActiveVolumeWei = 0n;
    list.forEach((trade, index) => {
      const time = times[index] as number;
      if (!/^\d+$/u.test(trade.nativeAmount) || !Number.isFinite(time)) return;
      const amount = BigInt(trade.nativeAmount);
      if (time >= since) {
        volume24hWei += amount;
        trades24h += 1;
      }
      if (lastTradeAt !== null && time >= lastTradeAt - dayMs) lastActiveVolumeWei += amount;
    });
    grouped.set(key, { trades: list, volume24hWei, trades24h, lastActiveVolumeWei, lastTradeAt });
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
    if (filters.network === "robinhood" && isElysiumChainId(item.chainId) && !item.ntt) return false;
    if (filters.network === "elysium" && !isElysiumChainId(item.chainId) && !item.ntt) return false;
    if (filters.status !== "all" && item.lifecycle !== filters.status) return false;
    if (filters.chains === "multichain" && !item.ntt) return false;
    if (filters.chains === "single" && item.ntt) return false;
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
    const score = (item: TokenListItem) => activity?.get(activityKey(item.chainId, item.address));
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
    chainId: token.chainId,
    address: token.address,
    name: token.name,
    symbol: token.symbol,
    metadataUri: token.metadataUri ?? null,
    lifecycle: token.lifecycle,
    graduationProgressPercent: graduationProgress(token),
    marketCapWei: marketCapFromRaised(token.chainId, token.nativeRaised),
    ntt: token.ntt ?? null,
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

function tradesEndpoint(chainId: number, token: string): string {
  return `${apiBaseUrl()}/v1/market/trades?chainId=${chainId}&limit=${recentTradeLimit}&token=${token}`;
}

function label(lifecycle: TokenListItem["lifecycle"]): string {
  if (lifecycle === "graduated") return "Graduated";
  if (lifecycle === "graduating") return "Graduating";
  if (lifecycle === "failed") return "Graduation failed";
  return "Bonding curve";
}
