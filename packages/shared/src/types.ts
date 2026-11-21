export type Address = `0x${string}`;
export type Hex = `0x${string}`;

export type NetworkStage = "testnet" | "mainnet";

export interface NativeCurrency {
  readonly name: string;
  readonly symbol: string;
  readonly decimals: 18;
}

export interface ChainTarget {
  readonly key: `robinhood-${NetworkStage}`;
  readonly chain: "robinhood";
  readonly stage: NetworkStage;
  readonly chainId: number;
  readonly name: string;
  readonly nativeCurrency: NativeCurrency;
  readonly publicRpcUrl: string;
  readonly explorerUrl: string;
}

export type Result<T, E extends string> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };
