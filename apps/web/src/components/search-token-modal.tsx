"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { shortAddress } from "../deployments";
import { availableNetworks } from "../network-state";
import type { TokenDetail } from "../token-detail-state";
import { TokenLogo } from "./token-logo";

export function SearchTokenModal({
  open,
  onClose,
}: Readonly<{ open: boolean; onClose: () => void }>) {
  const router = useRouter();
  const networks = useMemo(() => availableNetworks(), []);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [tokens, setTokens] = useState<readonly TokenDetail[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);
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
        const byKey = new Map<string, TokenDetail>();
        for (const token of responses.flat()) {
          const key = token.ntt ? token.address.toLowerCase() : `${token.chainId}:${token.address.toLowerCase()}`;
          const existing = byKey.get(key);
          if (!existing || (token.ntt && token.ntt.homeChainId === token.chainId)) {
            byKey.set(key, token);
          }
        }
        if (!controller.signal.aborted) setTokens([...byKey.values()]);
      } catch {
        if (!controller.signal.aborted) setTokens([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      controller.abort();
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [networks, onClose, open]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^\$/u, "");
    const list = !q
      ? tokens
      : tokens.filter(
          (token) =>
            token.name.toLowerCase().includes(q) ||
            token.symbol.toLowerCase().includes(q) ||
            token.address.toLowerCase().includes(q),
        );
    return list.slice(0, 8);
  }, [query, tokens]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  function selectToken(token: TokenDetail) {
    onClose();
    router.push(`/token/${token.address}?chainId=${token.chainId}`);
  }

  return (
    <div
      className="search-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Search tokens"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="search-modal">
        <div className="search-modal-input-row">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="search-modal-icon">
            <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M16.5 16.5L21 21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            placeholder="Search by token name, $ticker, or 0x contract address…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" && matches.length > 0) {
                event.preventDefault();
                setActiveIndex((prev) => (prev + 1) % matches.length);
              } else if (event.key === "ArrowUp" && matches.length > 0) {
                event.preventDefault();
                setActiveIndex((prev) => (prev - 1 + matches.length) % matches.length);
              } else if (event.key === "Enter" && matches[activeIndex]) {
                event.preventDefault();
                selectToken(matches[activeIndex]);
              }
            }}
          />
          <button type="button" className="search-modal-close" onClick={onClose}>
            Esc
          </button>
        </div>

        <div className="search-modal-body">
          {loading && tokens.length === 0 ? (
            <p className="search-modal-empty">Loading tokens across Robinhood &amp; Elysium…</p>
          ) : matches.length === 0 ? (
            <p className="search-modal-empty">No tokens match &ldquo;{query.trim()}&rdquo;.</p>
          ) : (
            <ul className="search-modal-results" role="listbox" aria-label="Matching tokens">
              {matches.map((token, index) => {
                const highlighted = index === activeIndex;
                return (
                  <li key={`${token.chainId}-${token.address}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={highlighted}
                      className={highlighted ? "search-result-item search-result-active" : "search-result-item"}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => selectToken(token)}
                    >
                      <span className="rewards-token-identity">
                        <TokenLogo
                          metadataUri={token.metadataUri}
                          symbol={token.symbol}
                          chainId={token.chainId}
                          multichain={Boolean(token.ntt)}
                        />
                        <span>
                          <strong>
                            {token.name} <small>${token.symbol}</small>
                          </strong>
                          <small className="search-result-ca">{shortAddress(token.address)}</small>
                        </span>
                      </span>
                      <span className={`lifecycle lifecycle-${token.lifecycle}`}>
                        {token.lifecycle}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
