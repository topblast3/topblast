export interface ChartTrade {
  readonly side: "buy" | "sell";
  readonly nativeAmount: string;
  readonly tokenAmount: string;
  readonly blockTimestamp: string;
}

export interface LinePoint {
  readonly time: number;
  readonly value: number;
}

export interface Candle {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

/** Supply used to turn a per-token price into a market cap (1 billion tokens). */
const supplyTokens = 1_000_000_000;

/**
 * Market cap in ETH implied by each trade (ETH paid or received per token times the
 * fixed supply), oldest first, one point per second as the chart library requires.
 */
export function marketCapPoints(trades: readonly ChartTrade[]): readonly LinePoint[] {
  const bySecond = new Map<number, number>();
  const ordered = [...trades]
    .map((trade) => ({ trade, time: Math.floor(new Date(trade.blockTimestamp).getTime() / 1_000) }))
    .filter(({ time }) => Number.isFinite(time))
    .sort((left, right) => left.time - right.time);
  for (const { trade, time } of ordered) {
    const native = Number(trade.nativeAmount);
    const tokens = Number(trade.tokenAmount);
    if (!(native > 0) || !(tokens > 0)) continue;
    bySecond.set(time, (native / tokens) * supplyTokens);
  }
  return [...bySecond].map(([time, value]) => ({ time, value }));
}

/** Groups points into OHLC candles; each candle opens at the previous close. */
export function candlesFrom(
  points: readonly LinePoint[],
  intervalSeconds: number,
): readonly Candle[] {
  const candles: Candle[] = [];
  for (const point of points) {
    const bucket = point.time - (point.time % intervalSeconds);
    const last = candles.at(-1);
    if (last && last.time === bucket) {
      candles[candles.length - 1] = {
        ...last,
        high: Math.max(last.high, point.value),
        low: Math.min(last.low, point.value),
        close: point.value,
      };
    } else {
      const open = last?.close ?? point.value;
      candles.push({
        time: bucket,
        open,
        high: Math.max(open, point.value),
        low: Math.min(open, point.value),
        close: point.value,
      });
    }
  }
  return candles;
}

/** Short ETH label for chart axes and tooltips, keeping small values readable. */
export function formatChartEth(value: number): string {
  if (!Number.isFinite(value)) return "";
  if (value === 0) return "0";
  const abs = Math.abs(value);
  if (abs >= 1_000) return value.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (abs >= 1) return value.toFixed(3);
  return value.toPrecision(3);
}

const subscriptDigits = "₀₁₂₃₄₅₆₇₈₉";

/**
 * Very small prices the way token screeners show them: leading zeros after
 * the decimal point are counted in a subscript, so 0.000000412 becomes 0.0₆412.
 */
export function formatTinyNumber(value: number): string {
  if (!Number.isFinite(value)) return "";
  if (value === 0) return "0";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1) return `${sign}${abs.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  if (abs >= 0.0001) return `${sign}${abs.toPrecision(3)}`;
  // Zeros between the decimal point and the first significant digit.
  const zeros = Math.ceil(-Math.log10(abs)) - 1;
  const digits = Math.round(abs * 10 ** (zeros + 3)).toString().slice(0, 3).replace(/0+$/u, "");
  const count = String(zeros)
    .split("")
    .map((digit) => subscriptDigits[Number(digit)])
    .join("");
  return `${sign}0.0${count}${digits || "0"}`;
}

/** Compact dollar label for chart axes: $950, $1.2K, $3.4M. */
export function formatChartUsd(value: number): string {
  if (!Number.isFinite(value)) return "";
  const abs = Math.abs(value);
  const units: readonly [number, string][] = [
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "K"],
  ];
  for (const [size, suffix] of units) {
    if (abs >= size) {
      const scaled = value / size;
      return `$${scaled.toFixed(Math.abs(scaled) >= 100 ? 0 : 2).replace(/\.?0+$/u, "")}${suffix}`;
    }
  }
  if (abs >= 1) return `$${value.toFixed(abs >= 100 ? 0 : 2)}`;
  return `$${formatTinyNumber(value)}`;
}
