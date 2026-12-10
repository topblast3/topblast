import assert from "node:assert/strict";
import test from "node:test";

import { createGateway } from "../src/index.mjs";

const origin = "https://topblast.example";

test("gateway forwards only a known route with request identity and CORS", async () => {
  let forwardedRequest;
  const gateway = configuredGateway(async (url, init) => {
    forwardedRequest = { url: url.toString(), init };
    return Response.json({ ok: true, data: [] });
  });
  const response = await gateway(
    new Request("https://api.topblast.example/v1/tokens?limit=20", {
      headers: { origin },
    }),
  );

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  assert.equal(response.headers.get("x-request-id"), "request-1");
  assert.equal(forwardedRequest.url, "http://backend.internal/v1/tokens?limit=20");
  assert.equal(forwardedRequest.init.headers.get("x-request-id"), "request-1");
});

test("gateway forwards the market overview route used by Explore", async () => {
  let forwardedUrl;
  const gateway = configuredGateway(async (url) => {
    forwardedUrl = url.toString();
    return Response.json({
      ok: true,
      data: { tokensLaunched: 0, trades24h: 0, volume24h: "0" },
    });
  });

  const response = await gateway(
    new Request("https://api.topblast.example/v1/market/overview?chainId=46630"),
  );

  assert.equal(response.status, 200);
  assert.equal(forwardedUrl, "http://backend.internal/v1/market/overview?chainId=46630");
});

test("gateway rejects unknown routes and origins before contacting upstream", async () => {
  let calls = 0;
  const gateway = configuredGateway(async () => {
    calls += 1;
    return Response.json({ ok: true });
  });

  const routeResponse = await gateway(new Request("https://api.topblast.example/admin"));
  const originResponse = await gateway(
    new Request("https://api.topblast.example/v1/health", {
      headers: { origin: "https://untrusted.example" },
    }),
  );
  assert.equal(routeResponse.status, 404);
  assert.equal(originResponse.status, 403);
  assert.equal(calls, 0);
});

test("gateway maps upstream failures to a readable service error", async () => {
  const gateway = configuredGateway(async () => {
    throw new Error("connection refused");
  });
  const response = await gateway(new Request("https://api.topblast.example/v1/health"));
  const body = await response.json();

  assert.equal(response.status, 502);
  assert.equal(body.error.code, "upstream-unavailable");
  assert.equal(body.error.requestId, "request-1");
});

test("gateway preserves metadata authorization and OAuth redirects", async () => {
  let authorization;
  let redirectMode;
  const gateway = configuredGateway(async (_url, init) => {
    authorization = init.headers.get("authorization");
    redirectMode = init.redirect;
    return new Response(null, {
      status: 302,
      headers: { location: "https://topblast.example/launch#x_session=test" },
    });
  });
  const response = await gateway(
    new Request("https://api.topblast.example/v1/auth/x/callback?code=test&state=test", {
      headers: { authorization: "Bearer session" },
    }),
  );

  assert.equal(response.status, 302);
  assert.equal(authorization, "Bearer session");
  assert.equal(redirectMode, "manual");
  assert.equal(response.headers.get("location"), "https://topblast.example/launch#x_session=test");
});

function configuredGateway(fetch) {
  return createGateway({
    upstreamBaseUrl: "http://backend.internal",
    allowedOrigins: [origin],
    timeoutMs: 5_000,
    createRequestId: () => "request-1",
    fetch,
  });
}

test("gateway forwards the token security, creator identity and trades routes", async () => {
  const forwarded = [];
  const gateway = configuredGateway(async (url) => {
    forwarded.push(new URL(url).pathname);
    return Response.json({ ok: true, data: {} });
  });
  const address = "0x1111111111111111111111111111111111111111";
  for (const path of [
    `/v1/tokens/${address}/security`,
    `/v1/identities/${address}`,
    "/v1/market/trades",
    "/v1/ntt/transfers",
  ]) {
    const response = await gateway(
      new Request(`https://api.topblast.example${path}?chainId=46630`),
    );
    assert.equal(response.status, 200, path);
  }
  assert.deepEqual(forwarded, [
    `/v1/tokens/${address}/security`,
    `/v1/identities/${address}`,
    "/v1/market/trades",
    "/v1/ntt/transfers",
  ]);
});
