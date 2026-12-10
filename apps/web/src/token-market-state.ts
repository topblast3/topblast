import { subscriptUnits } from "./number-format";

/** Fixed supply of every Topblast token (TopBlastConstants.TOTAL_SUPPLY), in wei units. */
export const tokenTotalSupply = 1_000_000_000n * 10n ** 18n;

/**
 * Marginal curve price in wei of ETH per whole token, matching
 * TopBlastCurveMath.marginalPriceWad: (vN + raised)^2 * 1e18 / (vN * vT).
 */
export function curvePriceWei(
  virtualNative: bigint,
  virtualTokens: bigint,
  nativeRaised: bigint,
): bigint | null {
  if (virtualNative <= 0n || virtualTokens <= 0n || nativeRaised < 0n) return null;
  const reserve = virtualNative + nativeRaised;
  return (reserve * reserve * 10n ** 18n) / (virtualNative * virtualTokens);
}

/**
 * Spot price in wei per whole token of a Uniswap v4 pool with native ETH as currency0:
 * sqrtPriceX96^2 / 2^192 is tokens per ETH, so the price is 1e18 * 2^192 / sqrtPriceX96^2.
 * Null for an uninitialized pool.
 */
export function poolPriceWei(sqrtPriceX96: bigint): bigint | null {
  if (sqrtPriceX96 <= 0n) return null;
  return (10n ** 18n << 192n) / (sqrtPriceX96 * sqrtPriceX96);
}

/**
 * Virtual native reserve each curve starts with, per chain. Mirrors
 * packages/shared/src/launch-profile.ts: Robinhood testnet 0.04 ETH, mainnet 0.248 ETH;
 * Elysium testnet 1.2 HYPE, mainnet 7.2 HYPE.
 */
const launchVirtualNativeWei: Readonly<Record<number, bigint>> = {
  46_630: 40_000_000_000_000_000n,
  4_663: 248_000_000_000_000_000n,
  99_801: 1_200_000_000_000_000_000n,
  99_901: 7_200_000_000_000_000_000n,
};

/** Market cap in wei from the indexed ETH raised, without an RPC read. */
export function marketCapFromRaised(chainId: number, nativeRaised: string): bigint | null {
  const virtualNative = launchVirtualNativeWei[chainId];
  if (virtualNative === undefined || !/^\d+$/u.test(nativeRaised)) return null;
  const price = curvePriceWei(virtualNative, tokenTotalSupply, BigInt(nativeRaised));
  return price === null ? null : marketCapWei(price);
}

/** Fully diluted market cap in wei: price per token times the fixed supply. */
export function marketCapWei(priceWei: bigint): bigint {
  return (priceWei * tokenTotalSupply) / 10n ** 18n;
}

/**
 * Market cap for display: compact US dollars ($850, $1.2K, $3.4M) when the ETH
 * price is known, otherwise ETH.
 */
export function formatMarketCap(wei: bigint, ethUsd: number | null, symbol = "ETH"): string {
  if (ethUsd === null) return formatEth(wei, symbol);
  return formatUsdCompact((Number(wei) / 1e18) * ethUsd);
}

/** Compact dollar amount: $0.42, $850, $1.2K, $12K, $3.4M, $1.1B. */
export function formatUsdCompact(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return "$0";
  const units: readonly [number, string][] = [
    [1e12, "T"],
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [size, suffix] of units) {
    if (usd >= size) {
      const scaled = usd / size;
      const digits = scaled >= 100 ? 0 : 1;
      return `$${scaled.toFixed(digits).replace(/\.0$/u, "")}${suffix}`;
    }
  }
  return usd >= 10 ? `$${Math.round(usd)}` : `$${usd.toFixed(2)}`;
}

/**
 * ETH price; very small values use the subscript form from formatEth, so
 * 0.00000000008025 ETH becomes 0.0₁₀8025 ETH.
 */
export function formatEthPrice(wei: bigint, symbol = "ETH"): string {
  return formatEth(wei, symbol);
}

/** Full decimal ETH value, for tooltips and copying. */
export function formatEthFull(wei: bigint, symbol = "ETH"): string {
  const whole = wei / 10n ** 18n;
  const fraction = (wei % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/u, "");
  return `${whole}${fraction ? `.${fraction}` : ""} ${symbol}`;
}

/**
 * Formats a wei amount in the chain's native currency (ETH on Robinhood, HYPE on Elysium)
 * with significant digits kept for very small prices.
 */
export function formatEth(wei: bigint, symbol = "ETH"): string {
  const negative = wei < 0n;
  const value = negative ? -wei : wei;
  const whole = value / 10n ** 18n;
  const fraction = (value % 10n ** 18n).toString().padStart(18, "0");
  let text: string;
  const tiny = whole === 0n ? subscriptUnits(value) : null;
  if (tiny !== null) text = tiny;
  else if (whole >= 1_000n) text = whole.toLocaleString("en-US");
  else if (whole > 0n) text = `${whole}.${fraction.slice(0, 4)}`.replace(/\.?0+$/u, "");
  else {
    const firstDigit = fraction.search(/[1-9]/u);
    text = firstDigit === -1 ? "0" : `0.${fraction.slice(0, firstDigit + 4)}`.replace(/0+$/u, "");
  }
  return `${negative ? "-" : ""}${text} ${symbol}`;
}

export interface HolderBalance {
  readonly address: `0x${string}`;
  readonly balance: bigint;
}

/**
 * Balances of every address holding the token, largest first, from Transfer events.
 * The zero address and the given contracts (the curve and its pool hold unsold supply)
 * are left out.
 */
export function holderBalances(
  transfers: readonly {
    readonly from: `0x${string}`;
    readonly to: `0x${string}`;
    readonly value: bigint;
  }[],
  excluded: readonly string[],
): readonly HolderBalance[] {
  const balances = new Map<`0x${string}`, bigint>();
  for (const { from, to, value } of transfers) {
    const sender = from.toLowerCase() as `0x${string}`;
    const receiver = to.toLowerCase() as `0x${string}`;
    balances.set(sender, (balances.get(sender) ?? 0n) - value);
    balances.set(receiver, (balances.get(receiver) ?? 0n) + value);
  }
  const skip = new Set([
    "0x0000000000000000000000000000000000000000",
    ...excluded.map((address) => address.toLowerCase()),
  ]);
  return [...balances]
    .filter(([address, balance]) => !skip.has(address) && balance > 0n)
    .map(([address, balance]) => ({ address, balance }))
    .sort((left, right) =>
      left.balance === right.balance ? 0 : left.balance > right.balance ? -1 : 1,
    );
}

/** Share of the fixed supply, as a percentage with two decimals. */
export function supplyShare(balance: bigint): string {
  const basisPoints = (balance * 10_000n) / tokenTotalSupply;
  if (basisPoints === 0n && balance > 0n) return "<0.01%";
  return `${(Number(basisPoints) / 100).toFixed(2)}%`;
}

/** Formats a token amount (18 decimals) as a whole-number string with separators. */
export function formatTokenAmount(amount: bigint): string {
  const whole = amount / 10n ** 18n;
  if (whole === 0n && amount > 0n) return "<1";
  return whole.toLocaleString("en-US");
}
