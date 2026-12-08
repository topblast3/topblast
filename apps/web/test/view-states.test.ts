import assert from "node:assert/strict";
import test from "node:test";

import { failed, loading, presentTokenList, type TokenListItem } from "../src/index.js";

test("token list exposes clear loading and empty states", () => {
  assert.equal(presentTokenList(loading()).kind, "loading");
  assert.deepEqual(presentTokenList({ status: "success", data: [] }), {
    kind: "empty",
    title: "No tokens yet",
    description: "Be the first to launch a token on Topblast",
  });
});

test("token list error preserves retry and request support information", () => {
  assert.deepEqual(
    presentTokenList(
      failed("Topblast is temporarily unavailable", {
        retryable: true,
        requestId: "request-1",
      }),
    ),
    {
      kind: "error",
      title: "Tokens could not be loaded",
      description: "Topblast is temporarily unavailable",
      canRetry: true,
      requestId: "request-1",
    },
  );
});

test("token list normalizes progress without mutating API data", () => {
  const item: TokenListItem = {
    chainId: 4_663,
    address: "0x0000000000000000000000000000000000000001",
    name: "Example",
    symbol: "EXAMPLE",
    lifecycle: "active",
    graduationProgressPercent: 105,
  };
  const view = presentTokenList({ status: "success", data: [item] });

  assert.equal(view.kind === "content" ? view.items[0]?.graduationProgressPercent : null, 100);
  assert.equal(item.graduationProgressPercent, 105);
});
