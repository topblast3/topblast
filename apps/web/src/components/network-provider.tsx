"use client";

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";

import {
  networkStorageKey,
  parseNetworkStage,
  type WebNetwork,
  type WebNetworkStage,
  webNetworks,
} from "../network-state";

interface NetworkContextValue {
  readonly network: WebNetwork;
  readonly selectNetwork: (stage: WebNetworkStage) => void;
}

const NetworkContext = createContext<NetworkContextValue | null>(null);

export function NetworkProvider({
  initialStage,
  children,
}: Readonly<{ initialStage: WebNetworkStage; children: ReactNode }>) {
  const [stage, setStage] = useState(initialStage);

  useEffect(() => {
    const storedStage = parseNetworkStage(window.localStorage.getItem(networkStorageKey));
    if (storedStage !== null) setStage(storedStage);
  }, []);

  const value = useMemo<NetworkContextValue>(
    () => ({
      network: webNetworks[stage],
      selectNetwork(nextStage) {
        setStage(nextStage);
        window.localStorage.setItem(networkStorageKey, nextStage);
      },
    }),
    [stage],
  );

  return <NetworkContext.Provider value={value}>{children}</NetworkContext.Provider>;
}

export function useNetwork(): NetworkContextValue {
  const value = useContext(NetworkContext);
  if (value === null) throw new Error("useNetwork must be used inside NetworkProvider");
  return value;
}
