"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { failed, loading, presentTokenList, type AsyncState, type TokenListItem } from "../index";
import { graduationProgress, type TokenDetail } from "../token-detail-state";
import { useNetwork } from "./network-provider";
import { TokenLogo } from "./token-logo";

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

  const view = presentTokenList(state);
  if (view.kind === "loading") return <TokenLoading />;
  if (view.kind === "empty" || view.kind === "error") return null;
  return (
    <div className="token-grid">
      {view.items.map((token) => (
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
    metadataUri: token.metadataUri ?? null,
    lifecycle: token.lifecycle,
    graduationProgressPercent: graduationProgress(token),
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
