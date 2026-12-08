"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { availableNetworks } from "../network-state";
import type { TokenDetail } from "../token-detail-state";
import { ChainIcon, NetworkSwitchBar } from "./chain-badge";
import { BridgePanel, NttPanel } from "./ntt-panel";
import { TokenLogo } from "./token-logo";

export function BridgeHub() {
  const networks = useMemo(() => availableNetworks(), []);
  const [tokens, setTokens] = useState<readonly TokenDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedAddress, setSelectedAddress] = useState<`0x${string}` | null>(null);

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
        const byAddress = new Map<string, TokenDetail>();
        for (const token of responses.flat()) {
          if (!token.ntt) continue;
          const key = token.address.toLowerCase();
          const existing = byAddress.get(key);
          if (!existing || token.ntt.homeChainId === token.chainId) {
            byAddress.set(key, token);
          }
        }
        const list = [...byAddress.values()];
        if (!controller.signal.aborted) {
          setTokens(list);
          setSelectedAddress((prev) => prev ?? list[0]?.address ?? null);
        }
      } catch {
        if (!controller.signal.aborted) setTokens([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [networks]);

  const selected = tokens.find((t) => t.address === selectedAddress) ?? tokens[0] ?? null;

  return (
    <div className="rewards-shell">
      <div className="rewards-toolbar">
        <NetworkSwitchBar label="Source chain" />
        <span className="data-status rewards-active-chain">
          <ChainIcon chain="robinhood" size={14} />
          <ChainIcon chain="elysium" size={14} />
          <span>Robinhood ↔ Elysium · 15% / 24h limit</span>
        </span>
      </div>

      {loading ? (
        <div className="status-loading" aria-busy="true">
          <span className="spinner" />
          <p>Loading multichain tokens…</p>
        </div>
      ) : tokens.length === 0 ? (
        <section className="data-panel reward-empty">
          <h2>No multichain tokens yet</h2>
          <p>
            Launch a token with Multichain (Wormhole NTT) enabled. Once it graduates on its home
            chain, native burn-and-mint bridging opens here.
          </p>
          <div className="buyback-actions">
            <Link className="button" href="/launch">
              Launch multichain token
            </Link>
            <Link className="button button-secondary" href="/explore">
              Explore tokens
            </Link>
          </div>
        </section>
      ) : (
        <div className="bridge-hub-grid">
          <section className="data-panel bridge-token-picker" aria-label="Multichain tokens">
            <h2>Multichain tokens ({tokens.length})</h2>
            <ul className="rewards-token-list">
              {tokens.map((token) => {
                const active = selected?.address === token.address;
                return (
                  <li key={token.address}>
                    <button
                      type="button"
                      className={active ? "bridge-picker-item bridge-picker-active" : "bridge-picker-item"}
                      onClick={() => setSelectedAddress(token.address)}
                    >
                      <span className="rewards-token-identity">
                        <TokenLogo
                          metadataUri={token.metadataUri}
                          symbol={token.symbol}
                          chainId={token.chainId}
                          multichain
                        />
                        <span>
                          <strong>{token.name}</strong>
                          <small>${token.symbol}</small>
                        </span>
                      </span>
                      <span className={`lifecycle lifecycle-${token.lifecycle}`}>
                        {token.ntt?.status === "live" ? "Bridge live" : token.lifecycle}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {selected && selected.ntt ? (
            <div className="bridge-hub-panels">
              <NttPanel ntt={selected.ntt} symbol={selected.symbol} />
              <BridgePanel token={selected.address} symbol={selected.symbol} ntt={selected.ntt} />
              <p className="bridge-hub-link">
                <Link href={`/token/${selected.address}?chainId=${selected.chainId}`}>
                  Open {selected.name} (${selected.symbol}) token page →
                </Link>
              </p>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
