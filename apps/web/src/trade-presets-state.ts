/** Quick-amount buttons on the trade panel, as percentages of the wallet balance. */
export type TradeSide = "buy" | "sell";
export type TradePresets = Readonly<Record<TradeSide, readonly number[]>>;

export const defaultTradePresets: TradePresets = {
  buy: [25, 50, 75, 100],
  sell: [25, 50, 75, 100],
};

export const tradePresetCount = 4;
const storageKey = "topblast.trade-presets.v1";

/**
 * ETH kept back when buying with "Max", so the wallet can still pay gas for the
 * buy itself and a later sell.
 */
export const buyGasReserveWei = 200_000_000_000_000n; // 0.0002 ETH

/** A preset is a percentage from 0.1 to 100 with at most one decimal. */
export function parsePresetPercent(value: string | number): number | null {
  const number = typeof value === "number" ? value : Number(value.trim().replace(",", "."));
  if (!Number.isFinite(number)) return null;
  const rounded = Math.round(number * 10) / 10;
  return rounded >= 0.1 && rounded <= 100 ? rounded : null;
}

function sanitizeSide(value: unknown, fallback: readonly number[]): readonly number[] {
  if (!Array.isArray(value) || value.length !== tradePresetCount) return fallback;
  const parsed = value.map((item) =>
    typeof item === "number" || typeof item === "string" ? parsePresetPercent(item) : null,
  );
  return parsed.every((item): item is number => item !== null) ? parsed : fallback;
}

export function readTradePresets(): TradePresets {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return defaultTradePresets;
    const value = JSON.parse(raw) as Partial<Record<TradeSide, unknown>>;
    return {
      buy: sanitizeSide(value.buy, defaultTradePresets.buy),
      sell: sanitizeSide(value.sell, defaultTradePresets.sell),
    };
  } catch {
    return defaultTradePresets;
  }
}

export function saveTradePresets(presets: TradePresets): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(presets));
  } catch {
    // Storage can be unavailable (private mode); presets then last for this visit.
  }
}

/**
 * Amount in wei for a percentage of the balance. Buying 100% keeps the gas reserve
 * back; selling 100% sells the whole balance so no dust is left.
 */
export function amountForPercent(balance: bigint, percent: number, side: TradeSide): bigint {
  if (balance <= 0n) return 0n;
  const spendable = side === "buy" ? balance - buyGasReserveWei : balance;
  if (spendable <= 0n) return 0n;
  if (percent >= 100) return spendable;
  const amount = (balance * BigInt(Math.round(percent * 10))) / 1_000n;
  return amount > spendable ? spendable : amount;
}

/** Exact decimal text for an 18-decimal amount, for the amount input. */
export function unitsToInput(units: bigint, decimals = 18): string {
  if (units <= 0n) return "";
  const divisor = 10n ** BigInt(decimals);
  const whole = units / divisor;
  const fraction = (units % divisor).toString().padStart(decimals, "0").replace(/0+$/u, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function presetLabel(percent: number): string {
  return percent >= 100 ? "Max" : `${percent}%`;
}
