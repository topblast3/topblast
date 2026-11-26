"use client";

import { useEffect, useState } from "react";

type CopyState = "idle" | "copied" | "failed";

export function CopyAddressButton({
  address,
  label,
}: Readonly<{ address: string; label: string }>) {
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => {
    if (state === "idle") return undefined;
    const timer = window.setTimeout(() => setState("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setState("copied");
    } catch {
      setState("failed");
    }
  };

  return (
    <button
      className={`copy-button copy-${state}`}
      type="button"
      onClick={() => void copy()}
      aria-label={`Copy ${label} address`}
      title="Copy address"
    >
      <CopyIcon copied={state === "copied"} />
      <span aria-live="polite">{copyLabel(state)}</span>
    </button>
  );
}

function CopyIcon({ copied }: Readonly<{ copied: boolean }>) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {copied ? (
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      ) : (
        <>
          <rect x="8" y="8" width="12" height="12" rx="3" />
          <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
        </>
      )}
    </svg>
  );
}

function copyLabel(state: CopyState): string {
  if (state === "copied") return "Copied";
  if (state === "failed") return "Copy failed";
  return "Copy";
}
