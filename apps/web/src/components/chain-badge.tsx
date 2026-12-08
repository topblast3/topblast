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
  if (chain === "elysium") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="chain-icon chain-icon-elysium"
      >
        <circle cx="12" cy="12" r="12" fill="#0f172a" />
        <path
          d="M12 4.5L17.8 12L12 19.5L6.2 12L12 4.5Z"
          stroke="#38bdf8"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M12 8.2L14.9 12L12 15.8L9.1 12L12 8.2Z" fill="#38bdf8" />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="chain-icon chain-icon-robinhood"
    >
      <circle cx="12" cy="12" r="12" fill="#00c805" />
      <path
        d="M15.8 6.4C12.2 6.8 9.2 9.4 8.2 13.1L6.8 17.6L11.3 16.2C14.8 15.1 17.1 11.9 17.2 8.2L17.2 6.2L15.8 6.4ZM11.5 14.1L9.9 14.6L10.4 13C11.1 10.7 12.9 9.1 15.2 8.6C14.8 11.1 13.4 13.2 11.5 14.1Z"
        fill="#0a0a0a"
      />
    </svg>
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
