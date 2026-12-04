import { subscriptUnits } from "./number-format";
import type { V4SwapExecution } from "./v4-trade-transaction";

export interface TradeQuote {
  readonly amountIn: string;
  readonly amountOut: string;
  readonly protocolFee: string;
  readonly creatorFee: string;
  readonly protectionTax: string;
  readonly limits: {
    readonly minimumOut: string;
    readonly maximumInput: string | null;
    readonly remainingWalletAllowance: string | null;
  };
  readonly willRevert: boolean;
  readonly revertReason: string | null;
  /** Present for a graduated token: execute through the official Universal Router. */
  readonly execution?: V4SwapExecution;
}

export function parseDecimalUnits(value: string, decimals = 18): bigint | null {
  if (!Number.isInteger(decimals) || decimals < 0) return null;
  const match = /^(0|[1-9][0-9]*)(?:\.([0-9]*))?$/u.exec(value.trim());
  if (!match?.[1]) return null;
  const fraction = match[2] ?? "";
  if (fraction.length > decimals) return null;
  const wholeUnits = BigInt(match[1]) * 10n ** BigInt(decimals);
  const fractionUnits = fraction ? BigInt(fraction.padEnd(decimals, "0")) : 0n;
  return wholeUnits + fractionUnits;
}

export function formatDecimalUnits(value: string, decimals = 18, visibleDecimals = 6): string {
  if (!/^[0-9]+$/u.test(value) || visibleDecimals < 0 || visibleDecimals > decimals) return "—";
  const units = BigInt(value);
  const tiny = subscriptUnits(units, decimals);
  if (tiny !== null) return tiny;
  const divisor = 10n ** BigInt(decimals);
  const whole = units / divisor;
  const fraction = (units % divisor)
    .toString()
    .padStart(decimals, "0")
    .slice(0, visibleDecimals)
    .replace(/0+$/u, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}
