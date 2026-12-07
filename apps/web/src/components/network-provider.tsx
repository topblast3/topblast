"use client";

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

import {
  availableNetworkKey,
  networkStorageKey,
  type WebNetwork,
  type WebNetworkKey,
  webNetworks,
} from "../network-state";

interface NetworkContextValue {
  readonly network: WebNetwork;
  readonly selectNetwork: (key: WebNetworkKey) => void;
}

const NetworkContext = createContext<NetworkContextValue | null>(null);

export function NetworkProvider({
  initialKey,
  children,
}: Readonly<{ initialKey: WebNetworkKey; children: ReactNode }>) {
  const [key, setKey] = useState(initialKey);

  useEffect(() => {
    try {
      // A key saved on another stage (a testnet pick on the mainnet site) is ignored.
      const storedKey = availableNetworkKey(window.localStorage.getItem(networkStorageKey));
      if (storedKey !== null) setKey(storedKey);
    } catch {
      // Storage can be blocked; the default network still works.
    }
  }, []);

  const value = useMemo<NetworkContextValue>(
    () => ({
      network: webNetworks[key],
      selectNetwork(nextKey) {
        setKey(nextKey);
        try {
          window.localStorage.setItem(networkStorageKey, nextKey);
        } catch {
          // Remembering the choice is optional.
        }
      },
    }),
    [key],
  );

  return <NetworkContext.Provider value={value}>{children}</NetworkContext.Provider>;
}

export function useNetwork(): NetworkContextValue {
  const value = useContext(NetworkContext);
  if (value === null) throw new Error("useNetwork must be used inside NetworkProvider");
  return value;
}
