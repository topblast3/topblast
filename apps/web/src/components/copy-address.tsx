"use client";

import { type MouseEvent, useEffect, useState } from "react";

/** Shortens an address to 0x1234…abcd. */
export function truncateAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}

/**
 * Contract address with a copy button. `truncate` shortens the visible text only;
 * the full address is always what gets copied. Safe inside a link: the button
 * stops the click from navigating.
 */
export function CopyAddress({
  address,
  truncate = false,
  label = "contract address",
}: Readonly<{ address: string; truncate?: boolean; label?: string }>) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1_600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
    } catch (error) {
      console.error("Topblast address copy failed", error);
    }
  }

  return (
    <span className={`copy-address${truncate ? " copy-address-short" : ""}`}>
      <code title={address}>{truncate ? truncateAddress(address) : address}</code>
      <button
        type="button"
        className={`copy-address-button${copied ? " copy-address-done" : ""}`}
        onClick={copy}
        aria-label={copied ? "Copied" : `Copy ${label}`}
        title={copied ? "Copied" : "Copy"}
      >
        {copied ? (
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3.5 8.5l3 3 6-7" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
            <path d="M10.5 3.5v-.5a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5" />
          </svg>
        )}
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? "Address copied" : ""}
      </span>
    </span>
  );
}
