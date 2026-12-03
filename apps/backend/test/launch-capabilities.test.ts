import assert from "node:assert/strict";
import test from "node:test";

import { createLaunchCapabilityHandler } from "../src/launch-capabilities.js";

test("X connection fails closed when Topblast OAuth credentials are absent", async () => {
  const handler = createLaunchCapabilityHandler({
    pinataJwt: null,
    xClientId: null,
    xClientSecret: null,
    xRedirectUri: null,
    webBaseUrl: "https://topblast.example",
    chainId: 46_630,
    attester: null,
  });
  const response = await handler(
    new Request("https://api.topblast.example/v1/auth/x/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ returnTo: "https://topblast.example/launch" }),
    }),
  );

  assert.equal(response?.status, 503);
  assert.deepEqual(await response?.json(), {
    ok: false,
    error: {
      code: "invalid-request",
      message: "X OAuth is not configured.",
      retryable: false,
      details: [],
    },
  });
});

test("metadata upload fails closed when Pinata is absent", async () => {
  const handler = createLaunchCapabilityHandler({
    pinataJwt: null,
    xClientId: "client",
    xClientSecret: "secret",
    xRedirectUri: "https://api.topblast.example/v1/auth/x/callback",
    webBaseUrl: "https://topblast.example",
    chainId: 46_630,
    attester: null,
  });
  const response = await handler(
    new Request("https://api.topblast.example/v1/metadata", { method: "POST" }),
  );

  assert.equal(response?.status, 503);
});
