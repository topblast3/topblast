export type Address = `0x${string}`;
export type Hex = `0x${string}`;

export type NetworkStage = "testnet" | "mainnet";

/** Chains Topblast runs on. Each chain has its own testnet and mainnet target. */
export type ChainFamily = "robinhood" | "elysium";

export type ChainKey = `${ChainFamily}-${NetworkStage}`;

/** Robinhood mainnet, Robinhood testnet, Elysium mainnet, Elysium testnet. */
export type SupportedChainId = 4_663 | 46_630 | 99_901 | 99_801;

export interface NativeCurrency {
  readonly name: string;
  readonly symbol: "ETH" | "HYPE";
  readonly decimals: 18;
}

export interface ChainTarget {
  readonly key: ChainKey;
  readonly chain: ChainFamily;
  readonly stage: NetworkStage;
  readonly chainId: number;
  readonly name: string;
  readonly nativeCurrency: NativeCurrency;
  readonly publicRpcUrl: string;
  readonly explorerUrl: string;
}

export type Result<T, E extends string> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };
