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
 * Virtual ETH reserve each curve starts with, per chain. Mirrors
 * packages/shared/src/launch-profile.ts (testnet 0.04 ETH, mainnet 0.248 ETH).
 */
const launchVirtualNativeWei: Readonly<Record<number, bigint>> = {
  46_630: 40_000_000_000_000_000n,
  4_663: 248_000_000_000_000_000n,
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
export function formatMarketCap(wei: bigint, ethUsd: number | null): string {
  if (ethUsd === null) return formatEth(wei);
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

const subscriptDigits = "₀₁₂₃₄₅₆₇₈₉";

/**
 * Compact ETH price for very small values, the way token screeners show them:
 * zeros after the decimal point are counted in a subscript, so
 * 0.00000000008025 ETH becomes 0.0₁₀8025 ETH. Values from 0.0001 up use formatEth.
 */
export function formatEthPrice(wei: bigint): string {
  if (wei <= 0n) return "0 ETH";
  if (wei >= 10n ** 14n) return formatEth(wei);
  const fraction = wei.toString().padStart(18, "0");
  const zeros = fraction.search(/[1-9]/u);
  const digits = fraction.slice(zeros, zeros + 4).replace(/0+$/u, "") || "0";
  const count = String(zeros)
    .split("")
    .map((digit) => subscriptDigits[Number(digit)])
    .join("");
  return `0.0${count}${digits} ETH`;
}

/** Full decimal ETH value, for tooltips and copying. */
export function formatEthFull(wei: bigint): string {
  const whole = wei / 10n ** 18n;
  const fraction = (wei % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/u, "");
  return `${whole}${fraction ? `.${fraction}` : ""} ETH`;
}

/** Formats a wei amount as ETH with significant digits kept for very small prices. */
export function formatEth(wei: bigint): string {
  const negative = wei < 0n;
  const value = negative ? -wei : wei;
  const whole = value / 10n ** 18n;
  const fraction = (value % 10n ** 18n).toString().padStart(18, "0");
  let text: string;
  if (whole >= 1_000n) text = whole.toLocaleString("en-US");
  else if (whole > 0n) text = `${whole}.${fraction.slice(0, 4)}`.replace(/\.?0+$/u, "");
  else {
    const firstDigit = fraction.search(/[1-9]/u);
    text = firstDigit === -1 ? "0" : `0.${fraction.slice(0, firstDigit + 4)}`.replace(/0+$/u, "");
  }
  return `${negative ? "-" : ""}${text} ETH`;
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
  return `${(Number(basisPoints) / 100).toFixed(2)}%`;
}

/** Formats a token amount (18 decimals) as a whole-number string with separators. */
export function formatTokenAmount(amount: bigint): string {
  const whole = amount / 10n ** 18n;
  if (whole === 0n && amount > 0n) return "<1";
  return whole.toLocaleString("en-US");
}
