export interface WalletSnapshot {
  readonly account: `0x${string}`;
  readonly chainId: number;
}

export function parseWalletAccount(value: unknown): `0x${string}` | null {
  if (typeof value !== "string" || !/^0x[a-fA-F0-9]{40}$/u.test(value)) return null;
  return value as `0x${string}`;
}

export type WalletConnectorId = "injected" | "walletconnect";

export function parseHexChainId(value: unknown): number | null {
  // WalletConnect answers eth_chainId with a number; injected wallets answer with hex.
  if (typeof value === "number") return Number.isSafeInteger(value) && value > 0 ? value : null;
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]+$/u.test(value)) return null;
  const chainId = Number.parseInt(value.slice(2), 16);
  return Number.isSafeInteger(chainId) ? chainId : null;
}

export function shortAccount(account: `0x${string}`): string {
  return `${account.slice(0, 6)}…${account.slice(-4)}`;
}

/**
 * Normalizes the WalletConnect project ID. Read it only on the server
 * (WALLETCONNECT_PROJECT_ID) so the value is never inlined into the browser bundle.
 */
export function walletConnectProjectId(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function parseWalletConnector(value: unknown): WalletConnectorId | null {
  return value === "injected" || value === "walletconnect" ? value : null;
}
