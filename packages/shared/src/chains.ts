import type { ChainTarget, NetworkStage } from "./types.js";

export const productName = "Topblast";

export const robinhoodChainIds = {
  mainnet: 4_663,
  testnet: 46_630,
} as const;

const nativeCurrency = {
  name: "Ether",
  symbol: "ETH",
  decimals: 18,
} as const;

export const robinhoodTargets = {
  mainnet: {
    key: "robinhood-mainnet",
    chain: "robinhood",
    stage: "mainnet",
    chainId: robinhoodChainIds.mainnet,
    name: "Robinhood Chain",
    nativeCurrency,
    publicRpcUrl: "https://rpc.mainnet.chain.robinhood.com",
    explorerUrl: "https://robinhoodchain.blockscout.com",
  },
  testnet: {
    key: "robinhood-testnet",
    chain: "robinhood",
    stage: "testnet",
    chainId: robinhoodChainIds.testnet,
    name: "Robinhood Chain Testnet",
    nativeCurrency,
    publicRpcUrl: "https://rpc.testnet.chain.robinhood.com",
    explorerUrl: "https://explorer.testnet.chain.robinhood.com",
  },
} as const satisfies Record<NetworkStage, ChainTarget>;

export function getRobinhoodTarget(stage: NetworkStage): ChainTarget {
  return robinhoodTargets[stage];
}

export function isRobinhoodChainId(chainId: number): boolean {
  return chainId === robinhoodChainIds.mainnet || chainId === robinhoodChainIds.testnet;
}
