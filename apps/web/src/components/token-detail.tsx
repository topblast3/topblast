"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { failed, loading, type AsyncState } from "../async-state";
import {
  formatNativeWei,
  manualGraduationFallback,
  presentTokenDetail,
  type TokenDetail as TokenDetailData,
} from "../token-detail-state";
import { CreatorIdentityBadge } from "./creator-identity-badge";
import { useNetwork } from "./network-provider";
import { TradePanel } from "./trade-panel";
import { TokenSecurityBadges } from "./token-security-badges";

interface TokenApiResponse {
  readonly ok: boolean;
  readonly data?: TokenDetailData;
  readonly error?: {
    readonly message?: string;
    readonly retryable?: boolean;
    readonly requestId?: string;
  };
}

export function TokenDetail({ address }: Readonly<{ address: string }>) {
  const { network } = useNetwork();
  const [state, setState] = useState<AsyncState<TokenDetailData>>({ status: "idle" });

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!isAddress(address)) {
        setState(failed("This token address is not valid.", { retryable: false }));
        return;
      }

      setState(loading());
      try {
        const response = await fetch(tokenEndpoint(address, network.chainId), {
          headers: { accept: "application/json" },
          signal: signal ?? null,
        });
        const payload = (await response.json()) as TokenApiResponse;
        if (!response.ok || !payload.ok || !payload.data) {
          setState(
            failed(payload.error?.message ?? "Token details could not be loaded.", {
              retryable: payload.error?.retryable ?? response.status >= 500,
              requestId: payload.error?.requestId ?? response.headers.get("x-request-id"),
            }),
          );
          return;
        }
        setState({ status: "success", data: payload.data });
      } catch {
        if (signal?.aborted) return;
        setState(failed("Topblast could not be reached. Check your connection and try again."));
      }
    },
    [address, network.chainId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const view = presentTokenDetail(state);
  if (view.kind === "loading") return <TokenDetailLoading />;
  if (view.kind === "error") {
    return (
      <TokenDetailError
        message={view.message}
        requestId={view.requestId}
        retry={view.canRetry ? () => void load() : null}
      />
    );
  }

  const { token, progressPercent } = view;
  return (
    <>
      <TokenIdentity token={token} />
      <div className="token-workspace">
        <div className="token-data-column">
          <TokenMetrics token={token} />
          <EmptyChart />
          <GraduationPanel token={token} progressPercent={progressPercent} />
          <ActivityPanel />
        </div>
        <TradePanel token={token} />
      </div>
    </>
  );
}

function TokenIdentity({ token }: Readonly<{ token: TokenDetailData }>) {
  return (
    <header className="token-identity">
      <span className="token-avatar token-avatar-large" aria-hidden="true">
        {token.symbol.slice(0, 2)}
      </span>
      <div>
        <div className="token-title-row">
          <h1>{token.name}</h1>
          <span>${token.symbol}</span>
          <span className={`lifecycle lifecycle-${token.lifecycle}`}>
            {lifecycleLabel(token.lifecycle)}
          </span>
          <CreatorIdentityBadge creator={token.creator} />
          <TokenSecurityBadges token={token.address} />
        </div>
        <p className="contract-line">
          <span>Contract</span>
          <code>{token.address}</code>
        </p>
      </div>
      <div className="indexed-network">
        <small>Network</small>
        <strong>{token.chainId === 4_663 ? "Robinhood Mainnet" : "Robinhood Testnet"}</strong>
        <span>Chain ID {token.chainId}</span>
      </div>
    </header>
  );
}

function TokenMetrics({ token }: Readonly<{ token: TokenDetailData }>) {
  return (
    <dl className="token-metrics">
      <Metric label="Price" value="Awaiting indexed trade" />
      <Metric label="Market cap" value="Awaiting indexed trade" />
      <Metric label="Raised" value={`${formatNativeWei(token.nativeRaised)} ETH`} />
      <Metric label="Holders" value="Indexing unavailable" />
    </dl>
  );
}

function Metric({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function EmptyChart() {
  return (
    <section className="data-panel chart-panel" aria-labelledby="chart-title">
      <div className="panel-heading">
        <div>
          <h2 id="chart-title">Onchain price</h2>
          <p>Built from confirmed curve and pool swaps.</p>
        </div>
        <span className="data-status">No indexed trades</span>
      </div>
      <div className="chart-empty" role="status">
        <span className="chart-line" aria-hidden="true" />
        <strong>Waiting for the first indexed trade</strong>
        <p>The chart will populate automatically after trade indexing is connected.</p>
      </div>
    </section>
  );
}

function GraduationPanel({
  token,
  progressPercent,
}: Readonly<{ token: TokenDetailData; progressPercent: number }>) {
  return (
    <section className="data-panel graduation-panel" aria-labelledby="graduation-title">
      <div className="panel-heading">
        <div>
          <h2 id="graduation-title">Graduation progress</h2>
          <p>ETH held by the curve toward automatic v4 liquidity.</p>
        </div>
        <strong>{progressPercent.toFixed(1)}%</strong>
      </div>
      <div
        className="progress-track progress-track-large"
        role="progressbar"
        aria-label="Graduation progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progressPercent}
      >
        <span style={{ width: `${progressPercent}%` }} />
      </div>
      <div className="progress-values">
        <span>{formatNativeWei(token.nativeRaised)} ETH raised</span>
        <span>{formatNativeWei(token.graduationThreshold)} ETH target</span>
      </div>
      <GraduationNotice token={token} />
    </section>
  );
}

function GraduationNotice({ token }: Readonly<{ token: TokenDetailData }>) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (token.lifecycle !== "graduating") return;
    const interval = window.setInterval(() => setNow(new Date()), 1_000);
    return () => window.clearInterval(interval);
  }, [token.lifecycle]);

  const fallback = manualGraduationFallback(token, now);
  if (fallback.kind === "hidden") return null;
  if (fallback.kind === "waiting-for-index") {
    return (
      <div className="graduation-notice" role="status">
        <strong>Automatic graduation is in progress</strong>
        <p>Waiting for the indexer to publish the threshold time. Trading remains paused.</p>
      </div>
    );
  }
  if (fallback.kind === "countdown") {
    return (
      <div className="graduation-notice" role="status">
        <strong>Automatic graduation is in progress</strong>
        <p>
          Manual fallback becomes available in {fallback.secondsRemaining} seconds if migration
          remains delayed.
        </p>
      </div>
    );
  }
  return (
    <div className="graduation-notice graduation-delayed" role="status">
      <strong>Graduation is taking longer than expected</strong>
      <p>
        Anyone can finalize the permissionless migration. Submission remains disabled until the
        reviewed deployment is published.
      </p>
      <button className="button button-secondary" type="button" disabled>
        Manual fallback pending deployment
      </button>
    </div>
  );
}

function ActivityPanel() {
  return (
    <section className="data-panel activity-panel" aria-labelledby="activity-title">
      <div className="activity-tabs" role="tablist" aria-label="Token activity">
        <button className="activity-tab-active" type="button" role="tab" aria-selected="true">
          Trades
        </button>
        <button type="button" role="tab" aria-selected="false" disabled>
          Holders
        </button>
        <button type="button" role="tab" aria-selected="false" disabled>
          Creator fees
        </button>
      </div>
      <div className="activity-empty" role="tabpanel">
        <strong id="activity-title">No trades indexed</strong>
        <p>Confirmed token activity will appear here when the event index is available.</p>
      </div>
    </section>
  );
}

function TokenDetailLoading() {
  return (
    <div className="token-detail-loading" aria-busy="true" aria-label="Loading token details">
      <div className="token-identity token-detail-skeleton" />
      <div className="token-workspace">
        <div className="token-data-column">
          <div className="token-metrics token-detail-skeleton" />
          <div className="data-panel chart-panel token-detail-skeleton" />
        </div>
        <div className="trade-panel token-detail-skeleton" />
      </div>
    </div>
  );
}

function TokenDetailError({
  message,
  requestId,
  retry,
}: Readonly<{
  message: string;
  requestId: string | null;
  retry: (() => void) | null;
}>) {
  return (
    <div className="state-card state-error" role="alert">
      <span className="state-icon" aria-hidden="true">
        !
      </span>
      <h1>Token could not be loaded</h1>
      <p>{message}</p>
      {requestId ? <small>Support ID: {requestId}</small> : null}
      <div className="state-actions">
        {retry ? (
          <button className="button" type="button" onClick={retry}>
            Try again
          </button>
        ) : null}
        <Link className="button button-secondary" href="/explore">
          Back to Explore
        </Link>
      </div>
    </div>
  );
}

function tokenEndpoint(address: string, chainId: number): string {
  const baseUrl = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
  return `${baseUrl}/v1/tokens/${address}?chainId=${chainId}`;
}

function isAddress(value: string): value is `0x${string}` {
  return /^0x[a-fA-F0-9]{40}$/u.test(value);
}

function lifecycleLabel(lifecycle: TokenDetailData["lifecycle"]): string {
  if (lifecycle === "graduated") return "Graduated";
  if (lifecycle === "graduating") return "Graduating";
  if (lifecycle === "failed") return "Graduation failed";
  return "Bonding curve";
}
