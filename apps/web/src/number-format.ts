const subscriptDigits = "₀₁₂₃₄₅₆₇₈₉";

/** Leading zeros at which small values switch to the subscript form (below 0.0001). */
export const subscriptMinZeros = 4;

/**
 * Short form for a value below 1, given its fractional digits (for example the
 * 18 decimals of a wei amount): the zeros after the decimal point are counted in a
 * subscript, the way token screeners show tiny prices. "000000000080250000"
 * becomes "0.0₁₀8025". Returns null when the value has fewer than
 * `subscriptMinZeros` leading zeros, so callers keep their normal formatting.
 */
export function subscriptFraction(fractionDigits: string, significant = 4): string | null {
  const zeros = fractionDigits.search(/[1-9]/u);
  if (zeros < subscriptMinZeros) return null;
  const digits =
    fractionDigits.slice(zeros, zeros + significant).replace(/0+$/u, "") || "0";
  const count = String(zeros)
    .split("")
    .map((digit) => subscriptDigits[Number(digit)])
    .join("");
  return `0.0${count}${digits}`;
}

/** subscriptFraction for an integer amount with `decimals` decimals, when it is below 1. */
export function subscriptUnits(units: bigint, decimals = 18): string | null {
  const divisor = 10n ** BigInt(decimals);
  if (units <= 0n || units >= divisor) return null;
  return subscriptFraction(units.toString().padStart(decimals, "0"));
}
