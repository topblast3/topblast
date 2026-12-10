"use client";

import { useCallback, useEffect, useState } from "react";

import { Hint } from "./hint";
import { networkByChainId } from "../network-state";
import { useNetwork } from "./network-provider";

interface SecurityView {
  readonly token: `0x${string}`;
  readonly tokenCode: "non-upgradeable";
  readonly lpDisposition: "burned" | null;
  readonly lpTransactionHash: `0x${string}` | null;
}

interface SecurityResponse {
  readonly ok: boolean;
  readonly data?: SecurityView;
}

type SecurityState =
  | { readonly kind: "loading" }
  | { readonly kind: "content"; readonly security: SecurityView }
  | { readonly kind: "error" };

export function TokenSecurityBadges({
  token,
  chainId,
}: Readonly<{ token: `0x${string}`; chainId?: number }>) {
  const { network } = useNetwork();
  const targetChainId = chainId ?? network.chainId;
  const explorerUrl = networkByChainId(targetChainId)?.explorerUrl ?? network.explorerUrl;
  const [state, setState] = useState<SecurityState>({ kind: "loading" });

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setState({ kind: "loading" });
      try {
        const response = await fetch(securityEndpoint(token, targetChainId), {
          headers: { accept: "application/json" },
          signal: signal ?? null,
        });
        const payload = (await response.json()) as SecurityResponse;
        setState(
          response.ok && payload.ok && payload.data
            ? { kind: "content", security: payload.data }
            : { kind: "error" },
        );
      } catch {
        if (!signal?.aborted) setState({ kind: "error" });
      }
    },
    [targetChainId, token],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (state.kind === "loading")
    return <span className="security-badge security-loading">Checking security</span>;
  if (state.kind === "error") {
    return (
      <button className="security-badge security-error" type="button" onClick={() => void load()}>
        Security unavailable · Retry
      </button>
    );
  }

  const { security } = state;
  return (
    <span className="security-badge-group">
      <a
        className="security-badge security-confirmed"
        href={`${explorerUrl}/address/${security.token}`}
        target="_blank"
        rel="noreferrer"
      >
        Non-upgradeable token
        <Hint text="The token contract is fixed bytecode deployed by the Topblast factory: no proxy and no owner. Nobody can change its code, mint more tokens, pause transfers or blacklist wallets. Click the badge to see it on the explorer." />
      </a>
      {security.lpDisposition === "burned" && security.lpTransactionHash ? (
        <a
          className="security-badge security-confirmed"
          href={`${explorerUrl}/tx/${security.lpTransactionHash}`}
          target="_blank"
          rel="noreferrer"
        >
          LP burned
          <Hint text="At graduation the Uniswap v4 liquidity position was burned (sent to the dead address), so liquidity can never be withdrawn. Click the badge to see the burn transaction." />
        </a>
      ) : (
        <span className="security-badge">
          LP burn pending
          <Hint text="Liquidity is still held by the bonding curve. When the token graduates, the Uniswap v4 liquidity position is burned automatically and this badge changes to LP burned. Nothing is wrong: it just has not graduated yet." />
        </span>
      )}
    </span>
  );
}

function securityEndpoint(token: string, chainId: number): string {
  const baseUrl = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
  return `${baseUrl}/v1/tokens/${token}/security?chainId=${chainId}`;
}
