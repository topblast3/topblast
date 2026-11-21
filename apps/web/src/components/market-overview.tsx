"use client";

import { useCallback, useEffect, useState } from "react";

import { formatDecimalUnits } from "../trade-quote-state";
import { useNetwork } from "./network-provider";

interface MarketOverviewData {
  readonly tokensLaunched: number;
  readonly trades24h: number;
  readonly volume24h: string;
}

interface MarketOverviewResponse {
  readonly ok: boolean;
  readonly data?: MarketOverviewData;
  readonly error?: { readonly message?: string; readonly requestId?: string };
}

type OverviewState =
  | { readonly kind: "loading" }
  | { readonly kind: "content"; readonly data: MarketOverviewData }
  | { readonly kind: "error"; readonly message: string; readonly requestId: string | null };

export function MarketOverview() {
  const { network } = useNetwork();
  const [state, setState] = useState<OverviewState>({ kind: "loading" });
  const load = useCallback(async (signal?: AbortSignal) => {
    setState({ kind: "loading" });
    try {
      const response = await fetch(endpoint(network.chainId), {
        headers: { accept: "application/json" },
        signal: signal ?? null,
      });
      const payload = (await response.json()) as MarketOverviewResponse;
      if (!response.ok || !payload.ok || !payload.data) {
        setState({
          kind: "error",
          message: payload.error?.message ?? "Market activity could not be loaded.",
          requestId: payload.error?.requestId ?? response.headers.get("x-request-id"),
        });
        return;
      }
      setState({ kind: "content", data: payload.data });
    } catch {
      if (signal?.aborted) return;
      setState({
        kind: "error",
        message: "Topblast could not load market activity. Check your connection and try again.",
        requestId: null,
      });
    }
  }, [network.chainId]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (state.kind === "error") {
    return (
      <div className="market-overview-error" role="alert">
        <div>
          <strong>Market activity unavailable</strong>
          <p>{state.message}</p>
          {state.requestId ? <small>Support ID: {state.requestId}</small> : null}
        </div>
        <button className="button button-secondary" type="button" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  }

  const data = state.kind === "content" ? state.data : null;
  return (
    <dl className="stats-grid" aria-busy={state.kind === "loading"}>
      <Stat label="Active network" value={network.shortName} detail="Selected in the header" />
      <Stat label="Tokens launched" value={data ? formatCount(data.tokensLaunched) : "Loading…"} detail="Indexed onchain" />
      <Stat label="Trades · 24h" value={data ? formatCount(data.trades24h) : "Loading…"} detail="Selected network" />
      <Stat label="Volume · 24h" value={data ? `${formatDecimalUnits(data.volume24h)} ETH` : "Loading…"} detail="Onchain trade volume" />
    </dl>
  );
}

function Stat({
  label,
  value,
  detail,
}: Readonly<{ label: string; value: string; detail: string }>) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
      <small>{detail}</small>
    </div>
  );
}

function formatCount(value: number): string {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
}

function endpoint(chainId: number): string {
  const baseUrl = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
  return `${baseUrl}/v1/market/overview?chainId=${chainId}`;
}
