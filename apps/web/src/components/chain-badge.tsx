"use client";

import { availableNetworks, type WebNetwork } from "../network-state";
import { useNetwork } from "./network-provider";

export function isElysiumChainId(chainId: number): boolean {
  return chainId === 99_901 || chainId === 99_801;
}

export function ChainIcon({
  chain,
  size = 16,
}: Readonly<{ chain: "robinhood" | "elysium"; size?: number }>) {
  const src = chain === "elysium" ? "/chains/elysium.jpg" : "/chains/robinhood.png";
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      decoding="async"
      aria-hidden="true"
      className={`chain-icon chain-icon-${chain}`}
    />
  );
}

/** Bottom-right corner chain indicator(s) on a token avatar. */
export function TokenChainBadges({
  chainId,
  multichain,
}: Readonly<{ chainId: number; multichain: boolean }>) {
  if (multichain) {
    return (
      <span
        className="token-chain-badges"
        title="Available on Robinhood Chain and Elysium"
        aria-label="Robinhood Chain and Elysium"
      >
        <ChainIcon chain="robinhood" size={16} />
        <ChainIcon chain="elysium" size={16} />
      </span>
    );
  }
  const chain: "robinhood" | "elysium" = isElysiumChainId(chainId) ? "elysium" : "robinhood";
  const label = chain === "elysium" ? "Elysium" : "Robinhood Chain";
  return (
    <span className="token-chain-badges" title={label} aria-label={label}>
      <ChainIcon chain={chain} size={16} />
    </span>
  );
}

/** Inline network switcher tabs synced with NetworkProvider for Launch, Fees, and Rewards. */
export function NetworkSwitchBar({
  label = "Network",
  onSelect,
}: Readonly<{ label?: string; onSelect?: (network: WebNetwork) => void }>) {
  const { network, selectNetwork } = useNetwork();
  const options = availableNetworks();

  return (
    <div className="network-switch-bar" role="group" aria-label={label}>
      <span className="network-switch-label">{label}</span>
      <div className="network-switch-pills">
        {options.map((option) => {
          const active = option.key === network.key;
          return (
            <button
              key={option.key}
              type="button"
              className={active ? "network-pill network-pill-active" : "network-pill"}
              aria-pressed={active}
              onClick={() => {
                selectNetwork(option.key);
                onSelect?.(option);
              }}
            >
              <ChainIcon chain={option.chain} size={16} />
              <span>{option.shortName}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
