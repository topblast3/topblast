import type { AsyncState } from "./async-state";
import type { NttToken } from "./ntt-state";
import { subscriptUnits } from "./number-format";

export interface TokenDetail {
  readonly chainId: 4_663 | 46_630 | 99_901 | 99_801;
  readonly address: `0x${string}`;
  readonly curve: `0x${string}`;
  readonly creator: `0x${string}`;
  readonly name: string;
  readonly symbol: string;
  readonly metadataUri?: string | null;
  readonly lifecycle: "active" | "graduating" | "graduated" | "failed";
  readonly nativeRaised: string;
  readonly graduationThreshold: string;
  readonly graduationStartedAt: string | null;
  readonly launchTransactionHash: `0x${string}`;
  /** NTT Mode (multichain) state; absent or null for a single-chain token. */
  readonly ntt?: NttToken | null;
}

export type TokenDetailView =
  | { readonly kind: "loading" }
  | {
      readonly kind: "error";
      readonly message: string;
      readonly canRetry: boolean;
      readonly requestId: string | null;
    }
  | { readonly kind: "content"; readonly token: TokenDetail; readonly progressPercent: number };

export type ManualGraduationFallback =
  | { readonly kind: "hidden" }
  | { readonly kind: "waiting-for-index" }
  | { readonly kind: "countdown"; readonly secondsRemaining: number }
  | { readonly kind: "available" };

const manualFallbackDelaySeconds = 120;

export function manualGraduationFallback(token: TokenDetail, now: Date): ManualGraduationFallback {
  if (token.lifecycle !== "graduating") return { kind: "hidden" };
  if (token.graduationStartedAt === null) return { kind: "waiting-for-index" };
  const startedAt = new Date(token.graduationStartedAt).getTime();
  if (Number.isNaN(startedAt)) return { kind: "waiting-for-index" };
  const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - startedAt) / 1_000));
  const secondsRemaining = manualFallbackDelaySeconds - elapsedSeconds;
  return secondsRemaining > 0 ? { kind: "countdown", secondsRemaining } : { kind: "available" };
}

export function presentTokenDetail(state: AsyncState<TokenDetail>): TokenDetailView {
  if (state.status === "idle" || state.status === "loading") return { kind: "loading" };

  if (state.status === "error") {
    return {
      kind: "error",
      message: state.message,
      canRetry: state.retryable,
      requestId: state.requestId,
    };
  }

  return {
    kind: "content",
    token: state.data,
    progressPercent: graduationProgress(state.data),
  };
}

export function graduationProgress(token: TokenDetail): number {
  if (token.lifecycle === "graduated") return 100;

  const raised = safeBigInt(token.nativeRaised);
  const threshold = safeBigInt(token.graduationThreshold);
  if (raised === null || threshold === null || threshold <= 0n) return 0;

  const basisPoints = (raised * 10_000n) / threshold;
  return Number(basisPoints > 10_000n ? 10_000n : basisPoints) / 100;
}

export function formatNativeWei(value: string): string {
  const amount = safeBigInt(value);
  if (amount === null) return "—";
  const tiny = subscriptUnits(amount);
  if (tiny !== null) return tiny;

  const whole = amount / 10n ** 18n;
  const fraction = (amount % 10n ** 18n).toString().padStart(18, "0").slice(0, 6);
  return `${whole}.${fraction}`;
}

function safeBigInt(value: string): bigint | null {
  if (!/^[0-9]+$/u.test(value)) return null;
  return BigInt(value);
}
