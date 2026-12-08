"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { availableNetworks } from "../network-state";
import { ChainIcon } from "./chain-badge";

type HealthLevel = "healthy" | "degraded" | "unavailable";

interface DependencyHealth {
  readonly name: "database" | "indexer" | "keeper" | "rpc";
  readonly status: HealthLevel;
  readonly message: string;
  readonly checkedAt: string;
}

interface ServiceHealth {
  readonly status: HealthLevel;
  readonly dependencies: readonly DependencyHealth[];
}

interface HealthResponse {
  readonly ok: boolean;
  readonly data?: ServiceHealth;
  readonly error?: { readonly message?: string; readonly requestId?: string };
}

type StatusState =
  | { readonly kind: "loading" }
  | { readonly kind: "content"; readonly health: ServiceHealth }
  | { readonly kind: "error"; readonly message: string; readonly requestId: string | null };

export function ServiceStatus() {
  const [state, setState] = useState<StatusState>({ kind: "loading" });
  const networks = useMemo(() => availableNetworks(), []);
  const [chainHeads, setChainHeads] = useState<ReadonlyMap<number, number | null>>(new Map());

  const load = useCallback(async (signal?: AbortSignal) => {
    setState({ kind: "loading" });
    void Promise.all(
      networks.map(async (net) => {
        try {
          const res = await fetch(net.rpcUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
            signal: signal ?? null,
          });
          const json = (await res.json()) as { result?: string };
          return [
            net.chainId,
            typeof json.result === "string" ? Number(BigInt(json.result)) : null,
          ] as const;
        } catch {
          return [net.chainId, null] as const;
        }
      }),
    ).then((entries) => {
      if (!signal?.aborted) setChainHeads(new Map(entries));
    });
    try {
      const response = await fetch(healthEndpoint(), {
        headers: { accept: "application/json" },
        signal: signal ?? null,
      });
      const payload = (await response.json()) as HealthResponse;
      if (!response.ok || !payload.ok || !payload.data) {
        setState({
          kind: "error",
          message: payload.error?.message ?? "Service status could not be loaded.",
          requestId: payload.error?.requestId ?? response.headers.get("x-request-id"),
        });
        return;
      }
      setState({ kind: "content", health: payload.data });
    } catch {
      if (signal?.aborted) return;
      setState({
        kind: "error",
        message: "Topblast services could not be reached. This does not affect your wallet.",
        requestId: null,
      });
    }
  }, [networks]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (state.kind === "loading") {
    return (
      <div className="status-loading" aria-busy="true" aria-label="Loading service status">
        <span className="spinner" />
        <p>Checking Topblast services…</p>
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="state-card state-error" role="alert">
        <span className="state-icon" aria-hidden="true">
          !
        </span>
        <h2>Status unavailable</h2>
        <p>{state.message}</p>
        {state.requestId ? <small>Support ID: {state.requestId}</small> : null}
        <button className="button button-secondary" type="button" onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className={`overall-status status-${state.health.status}`}>
        <span>Overall status</span>
        <strong>{statusLabel(state.health.status)}</strong>
      </div>
      {state.health.dependencies.length === 0 ? (
        <div className="state-card" role="status">
          <h2>No dependency checks published</h2>
          <p>The backend is responding, but individual dependency probes are not configured.</p>
        </div>
      ) : (
        <ul className="dependency-list">
          {state.health.dependencies.map((dependency, index) => (
            <li key={`${dependency.name}-${index}`}>
              <div>
                <strong>{dependencyLabel(dependency.name)}</strong>
                <p>{dependency.message}</p>
              </div>
              <span className={`dependency-state status-${dependency.status}`}>
                {statusLabel(dependency.status)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="status-chains-grid" aria-label="Network block heights">
        {networks.map((net) => {
          const head = chainHeads.get(net.chainId);
          return (
            <div className="status-chain-card" key={net.key}>
              <div className="status-chain-id">
                <ChainIcon chain={net.chain} size={22} />
                <span>
                  <strong>{net.name}</strong>
                  <small>Chain ID {net.chainId}</small>
                </span>
              </div>
              <strong>{head !== undefined && head !== null ? `#${head.toLocaleString("en-US")}` : "—"}</strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function healthEndpoint(): string {
  const baseUrl = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
  return `${baseUrl}/v1/health`;
}

function statusLabel(status: HealthLevel): string {
  if (status === "healthy") return "Operational";
  if (status === "degraded") return "Degraded";
  return "Unavailable";
}

function dependencyLabel(name: DependencyHealth["name"]): string {
  if (name === "rpc") return "Chain RPC";
  return name.charAt(0).toUpperCase() + name.slice(1);
}
