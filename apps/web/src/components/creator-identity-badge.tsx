"use client";

import { useCallback, useEffect, useState } from "react";

import { useNetwork } from "./network-provider";

type IdentityReason = "active" | "not-attested" | "revoked" | "expired";

interface IdentityView {
  readonly account: `0x${string}`;
  readonly status: "verified" | "unverified";
  readonly reason: IdentityReason;
  readonly attestationId: `0x${string}` | null;
  readonly expiresAt: string | null;
}

interface IdentityResponse {
  readonly ok: boolean;
  readonly data?: IdentityView;
  readonly error?: { readonly message?: string };
}

type IdentityState =
  | { readonly kind: "loading" }
  | { readonly kind: "content"; readonly identity: IdentityView }
  | { readonly kind: "error" };

export function CreatorIdentityBadge({ creator }: Readonly<{ creator: `0x${string}` }>) {
  const { network } = useNetwork();
  const [state, setState] = useState<IdentityState>({ kind: "loading" });

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setState({ kind: "loading" });
      try {
        const response = await fetch(identityEndpoint(creator, network.chainId), {
          headers: { accept: "application/json" },
          signal: signal ?? null,
        });
        const payload = (await response.json()) as IdentityResponse;
        if (!response.ok || !payload.ok || !payload.data) {
          setState({ kind: "error" });
          return;
        }
        setState({ kind: "content", identity: payload.data });
      } catch {
        if (signal?.aborted) return;
        setState({ kind: "error" });
      }
    },
    [creator, network.chainId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (state.kind === "loading") {
    return <span className="identity-badge identity-loading">Checking creator</span>;
  }
  if (state.kind === "error") {
    return (
      <button className="identity-badge identity-error" type="button" onClick={() => void load()}>
        Identity unavailable · Retry
      </button>
    );
  }

  const { identity } = state;
  if (identity.status === "verified") {
    return (
      <span
        className="identity-badge identity-verified"
        title={identity.expiresAt ? `Valid until ${formatDate(identity.expiresAt)}` : "No expiry"}
      >
        Creator verified
      </span>
    );
  }
  return (
    <span
      className="identity-badge identity-unverified"
      title={identityExplanation(identity.reason)}
    >
      {identityLabel(identity.reason)}
    </span>
  );
}

function identityEndpoint(creator: string, chainId: number): string {
  const baseUrl = process.env.NEXT_PUBLIC_TOPBLAST_API_URL?.replace(/\/$/u, "") ?? "";
  return `${baseUrl}/v1/identities/${creator}?chainId=${chainId}`;
}

function identityLabel(reason: IdentityReason): string {
  if (reason === "expired") return "Creator attestation expired";
  if (reason === "revoked") return "Creator attestation revoked";
  return "Creator not attested";
}

function identityExplanation(reason: IdentityReason): string {
  if (reason === "expired") return "The creator's identity attestation is no longer valid.";
  if (reason === "revoked") return "The creator's identity attestation was revoked.";
  return "No active creator identity attestation is indexed for this network.";
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "an unknown date" : date.toLocaleDateString("en-US");
}
