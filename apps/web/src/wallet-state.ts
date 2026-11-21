export interface WalletSnapshot {
  readonly account: `0x${string}`;
  readonly chainId: number;
}

export function parseWalletAccount(value: unknown): `0x${string}` | null {
  if (typeof value !== "string" || !/^0x[a-fA-F0-9]{40}$/u.test(value)) return null;
  return value as `0x${string}`;
}

export function parseHexChainId(value: unknown): number | null {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]+$/u.test(value)) return null;
  const chainId = Number.parseInt(value.slice(2), 16);
  return Number.isSafeInteger(chainId) ? chainId : null;
}

export function shortAccount(account: `0x${string}`): string {
  return `${account.slice(0, 6)}…${account.slice(-4)}`;
}
