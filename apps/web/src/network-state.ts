export type WebNetworkStage = "testnet" | "mainnet";

export interface WebNetwork {
  readonly stage: WebNetworkStage;
  readonly chainId: 46_630 | 4_663;
  readonly name: string;
  readonly shortName: string;
  readonly explorerUrl: string;
  readonly rpcUrl: string;
  readonly graduationThreshold: string;
  readonly factoryAddress: `0x${string}` | null;
  readonly swapRouterAddress: `0x${string}` | null;
}

export const networkStorageKey = "topblast.network-stage.v1";

export const webNetworks = {
  testnet: {
    stage: "testnet",
    chainId: 46_630,
    name: "Robinhood Chain Testnet",
    shortName: "Testnet",
    explorerUrl: "https://explorer.testnet.chain.robinhood.com",
    rpcUrl: "https://rpc.testnet.chain.robinhood.com",
    graduationThreshold: "0.1 ETH",
    factoryAddress: "0xDcED2F2C1cB310a8E076b9C829660103eDf0F908",
    swapRouterAddress: "0x2E51a77C0359891f44c7302343603EE0354aBd7b",
  },
  mainnet: {
    stage: "mainnet",
    chainId: 4_663,
    name: "Robinhood Chain",
    shortName: "Mainnet",
    explorerUrl: "https://robinhoodchain.blockscout.com",
    rpcUrl: "https://rpc.mainnet.chain.robinhood.com",
    graduationThreshold: "0.62 ETH",
    factoryAddress: null,
    swapRouterAddress: null,
  },
} as const satisfies Record<WebNetworkStage, WebNetwork>;

export function parseNetworkStage(value: unknown): WebNetworkStage | null {
  return value === "testnet" || value === "mainnet" ? value : null;
}

export function initialNetworkStage(value: string | undefined): WebNetworkStage {
  return value === "mainnet" ? "mainnet" : "testnet";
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
