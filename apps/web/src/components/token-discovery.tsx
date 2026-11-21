"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { failed, loading, presentTokenList, type AsyncState, type TokenListItem } from "../index";
import { graduationProgress, type TokenDetail } from "../token-detail-state";
import { useNetwork } from "./network-provider";

interface TokenApiResponse {
  readonly ok: boolean;
  readonly data?: readonly TokenDetail[];
  readonly error?: {
    readonly message?: string;
    readonly retryable?: boolean;
    readonly requestId?: string;
  };
}

export function TokenDiscovery({ limit }: Readonly<{ limit: number }>) {
  const { network } = useNetwork();
  const [state, setState] = useState<AsyncState<readonly TokenListItem[]>>({ status: "idle" });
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
          setState(
            failed(payload.error?.message ?? "Tokens could not be loaded. Please try again", {
              retryable: payload.error?.retryable ?? true,
              requestId: payload.error?.requestId ?? response.headers.get("x-request-id"),
            }),
          );
          return;
        }
        setState({ status: "success", data: payload.data.map(tokenListItem) });
      } catch {
        if (signal?.aborted) return;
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

  const view = presentTokenList(state);
  if (view.kind === "loading") return <TokenLoading />;
  if (view.kind === "empty") return <Empty title={view.title} description={view.description} />;
  if (view.kind === "error") {
    return (
      <div className="state-card state-error" role="alert">
        <span className="state-icon" aria-hidden="true">
          !
        </span>
        <h3>{view.title}</h3>
        <p>{view.description}</p>
        {view.requestId ? <small>Support ID: {view.requestId}</small> : null}
        {view.canRetry ? (
          <button className="button button-secondary" type="button" onClick={() => void load()}>
            Try again
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className="token-grid">
      {view.items.map((token) => (
        <Link className="token-card" href={`/token/${token.address}`} key={token.address}>
          <div className="token-card-heading">
            <span className="token-avatar" aria-hidden="true">
              {token.symbol.slice(0, 2)}
            </span>
            <div>
              <h3>{token.name}</h3>
              <p>${token.symbol}</p>
            </div>
            <span className={`lifecycle lifecycle-${token.lifecycle}`}>
              {label(token.lifecycle)}
            </span>
          </div>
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
      ))}
    </div>
  );
}

function tokenListItem(token: TokenDetail): TokenListItem {
  return {
    address: token.address,
    name: token.name,
    symbol: token.symbol,
    lifecycle: token.lifecycle,
    graduationProgressPercent: graduationProgress(token),
  };
}

function Empty({ title, description }: Readonly<{ title: string; description: string }>) {
  return (
    <div className="state-card" role="status">
      <span className="state-icon" aria-hidden="true">
        ✦
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      <Link className="button button-primary" href="/launch">
        Launch the first token
      </Link>
    </div>
  );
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

function tokenEndpoint(limit: number, chainId: number): string {
  const baseUrl = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
  return `${baseUrl}/v1/tokens?chainId=${chainId}&limit=${limit}`;
}

function label(lifecycle: TokenListItem["lifecycle"]): string {
  if (lifecycle === "graduated") return "Graduated";
  if (lifecycle === "graduating") return "Graduating";
  if (lifecycle === "failed") return "Graduation failed";
  return "Trading";
}
