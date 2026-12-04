"use client";

import { useEffect, useState } from "react";

import { useNetwork } from "./network-provider";

type PriceSymbol = "ETH" | "HYPE";

const pending = new Map<PriceSymbol, Promise<number | null>>();
const values = new Map<PriceSymbol, number | null>();

function loadNativeUsd(symbol: PriceSymbol): Promise<number | null> {
  let request = pending.get(symbol);
  if (!request) {
    request = fetch(`/api/eth-usd?symbol=${symbol}`, { headers: { accept: "application/json" } })
      .then(async (response) => {
        const payload = (await response.json()) as { usd?: unknown };
        const usd = Number(payload.usd);
        const value = Number.isFinite(usd) && usd > 0 ? usd : null;
        values.set(symbol, value);
        return value;
      })
      .catch((error: unknown) => {
        console.error("Topblast native price request failed", { symbol, error });
        pending.delete(symbol);
        return null;
      });
    pending.set(symbol, request);
  }
  return request;
}

/**
 * USD price of the active network's native currency (ETH or HYPE), shared by every
 * component on the page; null until known. Pass a symbol to read another currency.
 */
export function useEthUsd(symbol?: PriceSymbol): number | null {
  const { network } = useNetwork();
  const currency = symbol ?? network.nativeCurrency.symbol;
  const [usd, setUsd] = useState<number | null>(values.get(currency) ?? null);
  useEffect(() => {
    let active = true;
    setUsd(values.get(currency) ?? null);
    void loadNativeUsd(currency).then((next) => {
      if (active) setUsd(next);
    });
    return () => {
      active = false;
    };
  }, [currency]);
  return usd;
}
