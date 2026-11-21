import assert from "node:assert/strict";
import test from "node:test";

import type { AsyncState } from "../src/async-state";
import {
  formatNativeWei,
  graduationProgress,
  manualGraduationFallback,
  presentTokenDetail,
  type TokenDetail,
} from "../src/token-detail-state";

const token: TokenDetail = {
  chainId: 46_630,
  address: "0x1111111111111111111111111111111111111111",
  curve: "0x2222222222222222222222222222222222222222",
  creator: "0x3333333333333333333333333333333333333333",
  name: "Top Cat",
  symbol: "TCAT",
  lifecycle: "active",
  nativeRaised: "25000000000000000",
  graduationThreshold: "100000000000000000",
  graduationStartedAt: null,
  launchTransactionHash: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
};

test("token detail derives bounded graduation progress from integer values", () => {
  assert.equal(graduationProgress(token), 25);
  assert.equal(graduationProgress({ ...token, nativeRaised: "200000000000000000" }), 100);
  assert.equal(graduationProgress({ ...token, graduationThreshold: "invalid" }), 0);
});

test("graduated token always presents complete progress", () => {
  assert.equal(graduationProgress({ ...token, lifecycle: "graduated", nativeRaised: "0" }), 100);
});

test("native wei formatting does not lose integer precision", () => {
  assert.equal(formatNativeWei("100000000000000000"), "0.100000");
  assert.equal(formatNativeWei("invalid"), "—");
});

test("token detail preserves retry and support information", () => {
  const state: AsyncState<TokenDetail> = {
    status: "error",
    message: "Indexer unavailable",
    retryable: true,
    requestId: "request-14",
  };

  assert.deepEqual(presentTokenDetail(state), {
    kind: "error",
    message: "Indexer unavailable",
    canRetry: true,
    requestId: "request-14",
  });
});

test("manual graduation fallback becomes prominent only after two minutes", () => {
  const graduating = {
    ...token,
    lifecycle: "graduating" as const,
    graduationStartedAt: "2026-11-21T00:00:00.000Z",
  };
  assert.deepEqual(manualGraduationFallback(graduating, new Date("2026-11-21T00:01:30.000Z")), {
    kind: "countdown",
    secondsRemaining: 30,
  });
  assert.deepEqual(manualGraduationFallback(graduating, new Date("2026-11-21T00:02:00.000Z")), {
    kind: "available",
  });
  assert.deepEqual(manualGraduationFallback(token, new Date()), { kind: "hidden" });
});
