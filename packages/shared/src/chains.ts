import type { ChainFamily, ChainKey, ChainTarget, NativeCurrency, NetworkStage } from "./types.js";

export const productName = "Topblast";

export const robinhoodChainIds = {
  mainnet: 4_663,
  testnet: 46_630,
} as const;

/** Kinetiq Elysium: an Arbitrum Orbit chain that settles to HyperEVM and pays gas in HYPE. */
export const elysiumChainIds = {
  mainnet: 99_901,
  testnet: 99_801,
} as const;

const ether = {
  name: "Ether",
  symbol: "ETH",
  decimals: 18,
} as const satisfies NativeCurrency;

const hype = {
  name: "HYPE",
  symbol: "HYPE",
  decimals: 18,
} as const satisfies NativeCurrency;

export const robinhoodTargets = {
  mainnet: {
    key: "robinhood-mainnet",
    chain: "robinhood",
    stage: "mainnet",
    chainId: robinhoodChainIds.mainnet,
    name: "Robinhood Chain",
    nativeCurrency: ether,
    publicRpcUrl: "https://rpc.mainnet.chain.robinhood.com",
    explorerUrl: "https://robinhoodchain.blockscout.com",
  },
  testnet: {
    key: "robinhood-testnet",
    chain: "robinhood",
    stage: "testnet",
    chainId: robinhoodChainIds.testnet,
    name: "Robinhood Chain Testnet",
    nativeCurrency: ether,
    publicRpcUrl: "https://rpc.testnet.chain.robinhood.com",
    explorerUrl: "https://explorer.testnet.chain.robinhood.com",
  },
} as const satisfies Record<NetworkStage, ChainTarget>;

export const elysiumTargets = {
  mainnet: {
    key: "elysium-mainnet",
    chain: "elysium",
    stage: "mainnet",
    chainId: elysiumChainIds.mainnet,
    name: "Elysium",
    nativeCurrency: hype,
    publicRpcUrl: "https://rpc.elysium.kinetiq.xyz",
    explorerUrl: "https://elysium.kinetiq.xyz/explorer",
  },
  testnet: {
    key: "elysium-testnet",
    chain: "elysium",
    stage: "testnet",
    chainId: elysiumChainIds.testnet,
    name: "Elysium Testnet",
    nativeCurrency: hype,
    publicRpcUrl: "https://testnet-rpc.elysium.kinetiq.xyz",
    explorerUrl: "https://elysium.kinetiq.xyz/testnet-explorer",
  },
} as const satisfies Record<NetworkStage, ChainTarget>;

export const chainTargets = {
  robinhood: robinhoodTargets,
  elysium: elysiumTargets,
} as const satisfies Record<ChainFamily, Record<NetworkStage, ChainTarget>>;

export const supportedChainTargets: readonly ChainTarget[] = Object.values(chainTargets).flatMap(
  (targets) => [targets.testnet, targets.mainnet],
);

export const supportedChainIds: readonly number[] = supportedChainTargets.map(
  (target) => target.chainId,
);

export function getRobinhoodTarget(stage: NetworkStage): ChainTarget {
  return robinhoodTargets[stage];
}

export function getChainTarget(chain: ChainFamily, stage: NetworkStage): ChainTarget {
  return chainTargets[chain][stage];
}

export function chainTargetById(chainId: number): ChainTarget | null {
  return supportedChainTargets.find((target) => target.chainId === chainId) ?? null;
}

export function chainTargetByKey(key: string): ChainTarget | null {
  return supportedChainTargets.find((target) => target.key === key) ?? null;
}

export function isSupportedChainId(chainId: number): boolean {
  return chainTargetById(chainId) !== null;
}

export function isRobinhoodChainId(chainId: number): boolean {
  return chainId === robinhoodChainIds.mainnet || chainId === robinhoodChainIds.testnet;
}

export function isElysiumChainId(chainId: number): boolean {
  return chainId === elysiumChainIds.mainnet || chainId === elysiumChainIds.testnet;
}

export function parseChainKey(value: string): ChainKey | null {
  return chainTargetByKey(value)?.key ?? null;
}
