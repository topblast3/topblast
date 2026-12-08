export type WebNetworkStage = "testnet" | "mainnet";
export type WebChain = "robinhood" | "elysium";
export type WebNetworkKey = `${WebChain}-${WebNetworkStage}`;
export type NativeSymbol = "ETH" | "HYPE";

export interface WebNetwork {
  readonly key: WebNetworkKey;
  readonly chain: WebChain;
  readonly stage: WebNetworkStage;
  readonly chainId: 46_630 | 4_663 | 99_801 | 99_901;
  readonly name: string;
  readonly shortName: string;
  readonly nativeCurrency: { readonly name: string; readonly symbol: NativeSymbol };
  readonly explorerUrl: string;
  readonly rpcUrl: string;
  readonly graduationThreshold: string;
  readonly factoryAddress: `0x${string}` | null;
  readonly swapRouterAddress: `0x${string}` | null;
  readonly nttFactoryAddress: `0x${string}` | null;
  readonly nttSwapRouterAddress: `0x${string}` | null;
}

export const networkStorageKey = "topblast.network.v2";

const ether = { name: "Ether", symbol: "ETH" } as const;
const hype = { name: "HYPE", symbol: "HYPE" } as const;

/**
 * Every network Topblast runs on. A network without a factory address is listed but not
 * yet deployed, so launches and trades stay disabled there.
 */
export const webNetworks = {
  "robinhood-testnet": {
    key: "robinhood-testnet",
    chain: "robinhood",
    stage: "testnet",
    chainId: 46_630,
    name: "Robinhood Chain Testnet",
    shortName: "Robinhood Testnet",
    nativeCurrency: ether,
    explorerUrl: "https://explorer.testnet.chain.robinhood.com",
    rpcUrl: "https://rpc.testnet.chain.robinhood.com",
    graduationThreshold: "0.1 ETH",
    factoryAddress: "0xDcED2F2C1cB310a8E076b9C829660103eDf0F908",
    swapRouterAddress: "0x2E51a77C0359891f44c7302343603EE0354aBd7b",
    nttFactoryAddress: null,
    nttSwapRouterAddress: null,
  },
  "robinhood-mainnet": {
    key: "robinhood-mainnet",
    chain: "robinhood",
    stage: "mainnet",
    chainId: 4_663,
    name: "Robinhood Chain",
    shortName: "Robinhood",
    nativeCurrency: ether,
    explorerUrl: "https://robin.etherscan.io",
    rpcUrl: "https://rpc.mainnet.chain.robinhood.com",
    graduationThreshold: "0.62 ETH",
    factoryAddress: "0xE43f97E0BDf8ff40B36e1196838E09eF80d32dE8",
    swapRouterAddress: "0xd6dA9753934c287499b9d9a034dE93412c4955D1",
    nttFactoryAddress: "0xF31655d738705425493020A7C1960FC9139029FE",
    nttSwapRouterAddress: "0x57006B3A80738aCE6b5860Ea91e4055f79c1f758",
  },
  "elysium-testnet": {
    key: "elysium-testnet",
    chain: "elysium",
    stage: "testnet",
    chainId: 99_801,
    name: "Elysium Testnet",
    shortName: "Elysium Testnet",
    nativeCurrency: hype,
    explorerUrl: "https://elysium.kinetiq.xyz/testnet-explorer",
    rpcUrl: "https://testnet-rpc.elysium.kinetiq.xyz",
    graduationThreshold: "3 HYPE",
    factoryAddress: null,
    swapRouterAddress: null,
    nttFactoryAddress: null,
    nttSwapRouterAddress: null,
  },
  "elysium-mainnet": {
    key: "elysium-mainnet",
    chain: "elysium",
    stage: "mainnet",
    chainId: 99_901,
    name: "Elysium",
    shortName: "Elysium",
    nativeCurrency: hype,
    explorerUrl: "https://elysium.kinetiq.xyz/explorer",
    rpcUrl: "https://rpc.elysium.kinetiq.xyz",
    graduationThreshold: "18 HYPE",
    factoryAddress: "0xB699ca9D4125CB35715Ba15199bE17131B09a564",
    swapRouterAddress: "0xE49b9c6B8aAe69B017550C688310783168D2b48A",
    nttFactoryAddress: "0xE04bb5B9421254D4636610618cb06fCa4E1B77e1",
    nttSwapRouterAddress: "0x32490Cb9f74edB98B4EE2E112cB41d6604F0472F",
  },
} as const satisfies Record<WebNetworkKey, WebNetwork>;

export const webNetworkList: readonly WebNetwork[] = Object.values(webNetworks);

export function networkByChainId(chainId: number): WebNetwork | null {
  return webNetworkList.find((network) => network.chainId === chainId) ?? null;
}

/** Native currency symbol of a chain; ETH for unknown chains. */
export function nativeSymbol(chainId: number): NativeSymbol {
  return networkByChainId(chainId)?.nativeCurrency.symbol ?? "ETH";
}

/** Accepts a network key; the older "testnet"/"mainnet" values mean Robinhood. */
export function parseNetworkKey(value: unknown): WebNetworkKey | null {
  if (value === "testnet") return "robinhood-testnet";
  if (value === "mainnet") return "robinhood-mainnet";
  return typeof value === "string" && value in webNetworks ? (value as WebNetworkKey) : null;
}

/**
 * NEXT_PUBLIC_TOPBLAST_STAGE may hold a network key or a Robinhood stage. Without it the site
 * serves mainnet; a testnet site must set NEXT_PUBLIC_TOPBLAST_STAGE=testnet.
 */
export function initialNetworkKey(value: string | undefined): WebNetworkKey {
  return parseNetworkKey(value) ?? "robinhood-mainnet";
}

/** Stage this deployment serves (NEXT_PUBLIC_TOPBLAST_STAGE); site copy follows it. */
export function deploymentStage(): WebNetworkStage {
  return webNetworks[initialNetworkKey(process.env.NEXT_PUBLIC_TOPBLAST_STAGE)].stage;
}

/**
 * Networks a visitor may pick on this deployment: only those of its stage, so a mainnet
 * site never offers a testnet. Testnet support stays in code behind
 * NEXT_PUBLIC_TOPBLAST_STAGE=testnet.
 */
export function availableNetworks(
  stage: WebNetworkStage = deploymentStage(),
): readonly WebNetwork[] {
  return webNetworkList.filter((network) => network.stage === stage);
}

/** A stored or requested network key, kept only when this deployment serves its stage. */
export function availableNetworkKey(
  value: unknown,
  stage: WebNetworkStage = deploymentStage(),
): WebNetworkKey | null {
  const key = parseNetworkKey(value);
  return key !== null && webNetworks[key].stage === stage ? key : null;
}

/** The Robinhood and Elysium networks of one stage, for copy that names both chains. */
export function stageNetworks(stage: WebNetworkStage = deploymentStage()) {
  return {
    robinhood: webNetworks[`robinhood-${stage}`],
    elysium: webNetworks[`elysium-${stage}`],
  } as const;
}

export function officialXProfile(value = process.env.NEXT_PUBLIC_TOPBLAST_X_URL): {
  readonly url: string;
  readonly handle: string;
} {
  const trimmed = value?.trim();
  if (!trimmed) return { url: "https://x.com/topblast3", handle: "topblast3" };
  if (trimmed.startsWith("https://")) {
    try {
      const parsed = new URL(trimmed);
      const handle = parsed.pathname.split("/").filter(Boolean)[0] ?? "topblast3";
      return { url: parsed.toString(), handle };
    } catch {
      return { url: "https://x.com/topblast3", handle: "topblast3" };
    }
  }
  const handle = trimmed.replace(/^@/u, "");
  return { url: `https://x.com/${handle}`, handle };
}
