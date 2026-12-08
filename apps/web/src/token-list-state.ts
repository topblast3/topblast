import type { AsyncState } from "./async-state";
import type { NttToken } from "./ntt-state";

export interface TokenListItem {
  readonly chainId: number;
  readonly address: `0x${string}`;
  readonly name: string;
  readonly symbol: string;
  readonly metadataUri?: string | null;
  readonly lifecycle: "active" | "graduating" | "graduated" | "failed";
  readonly graduationProgressPercent: number;
  /** Market cap in wei derived from the indexed ETH raised. */
  readonly marketCapWei?: bigint | null;
  /** NTT Mode (multichain) state; absent or null for a single-chain token. */
  readonly ntt?: NttToken | null;
}

export type TokenListView =
  | { readonly kind: "loading"; readonly title: "Loading tokens"; readonly description: string }
  | { readonly kind: "empty"; readonly title: "No tokens yet"; readonly description: string }
  | {
      readonly kind: "error";
      readonly title: "Tokens could not be loaded";
      readonly description: string;
      readonly canRetry: boolean;
      readonly requestId: string | null;
    }
  | { readonly kind: "content"; readonly items: readonly TokenListItem[] };

export function presentTokenList(state: AsyncState<readonly TokenListItem[]>): TokenListView {
  if (state.status === "idle" || state.status === "loading") {
    return {
      kind: "loading",
      title: "Loading tokens",
      description: "This should only take a moment",
    };
  }
  if (state.status === "error") {
    return {
      kind: "error",
      title: "Tokens could not be loaded",
      description: state.message,
      canRetry: state.retryable,
      requestId: state.requestId,
    };
  }
  if (state.data.length === 0) {
    return {
      kind: "empty",
      title: "No tokens yet",
      description: "Be the first to launch a token on Topblast",
    };
  }
  return { kind: "content", items: state.data.map(normalizeProgress) };
}

function normalizeProgress(item: TokenListItem): TokenListItem {
  return {
    ...item,
    graduationProgressPercent: Math.min(100, Math.max(0, item.graduationProgressPercent)),
  };
}
