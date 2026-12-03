"use client";

import { useEffect, useState } from "react";

let pending: Promise<number | null> | null = null;
let value: number | null = null;

function loadEthUsd(): Promise<number | null> {
  pending ??= fetch("/api/eth-usd", { headers: { accept: "application/json" } })
    .then(async (response) => {
      const payload = (await response.json()) as { usd?: unknown };
      const usd = Number(payload.usd);
      value = Number.isFinite(usd) && usd > 0 ? usd : null;
      return value;
    })
    .catch((error: unknown) => {
      console.error("Topblast ETH price request failed", error);
      pending = null;
      return null;
    });
  return pending;
}

/** ETH price in USD, shared by every component on the page; null until known. */
export function useEthUsd(): number | null {
  const [usd, setUsd] = useState<number | null>(value);
  useEffect(() => {
    let active = true;
    void loadEthUsd().then((next) => {
      if (active) setUsd(next);
    });
    return () => {
      active = false;
    };
  }, []);
  return usd;
}
