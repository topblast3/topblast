import assert from "node:assert/strict";
import test from "node:test";

import type { Address, QuoteRequest, QuoteResponse, TokenRoute } from "@topblast/shared";

import {
  HealthService,
  IdentityService,
  PostgresIdentityRepository,
  PostgresMarketRepository,
  PostgresRouteRepository,
  PostgresTokenRepository,
  RobinhoodQuoteSimulator,
  TokenSecurityService,
  QuoteService,
  RouteService,
  TokenService,
  createBackendHandler,
  type BackendServices,
  type QueryClient,
  type RouteRepository,
  type TokenRepository,
} from "../src/index.js";

const address = "0x0000000000000000000000000000000000000001" as Address;

test("token list preserves an empty state and validates bounds", async () => {
  const repository: TokenRepository = {
    findByAddress: async () => null,
    list: async () => [],
  };
  const service = new TokenService(repository);

  assert.deepEqual(await service.list(46_630, 20, null), { ok: true, data: [] });
  assert.equal((await service.list(46_630, 101, null)).ok, false);
  assert.equal((await service.list(46_630, 20, "invalid-cursor")).ok, false);
});

test("quote service reports validation and typed simulation failures", async () => {
  const service = new QuoteService({
    simulate: async () => ({
      ok: false,
      code: "graduation-in-progress",
      message: "Token is graduating",
      retryable: true,
    }),
  });

  assert.equal((await service.quote(quoteRequest(0n))).ok, false);
  assert.deepEqual(await service.quote(quoteRequest(1n)), {
    ok: false,
    error: {
      code: "simulation-failed",
      message: "Token is graduating",
      retryable: true,
      details: ["graduation-in-progress"],
    },
  });
});

test("quote service returns a recipient-aware simulation", async () => {
  const expected = quoteResponse();
  const service = new QuoteService({ simulate: async () => ({ ok: true, quote: expected }) });
  assert.deepEqual(await service.quote(quoteRequest(1n)), { ok: true, data: expected });
});

test("post-graduation route stays unavailable until explicitly executable", async () => {
  const route: TokenRoute = {
    venue: "uniswap-v4",
    token: address,
    poolManager: address,
    universalRouter: address,
    permit2: address,
    quoter: address,
    curve: address,
    poolKey: { currency0: address, currency1: address, fee: 0, tickSpacing: 60, hooks: address },
    hook: address,
    executable: false,
    unavailableReason: "Fork verification has not passed",
  };
  const repository: RouteRepository = { resolve: async () => route };
  const result = await new RouteService(repository).resolve(46_630, address);

  assert.deepEqual(result, {
    ok: false,
    error: {
      code: "route-unavailable",
      message: "Fork verification has not passed",
      retryable: false,
      details: [],
    },
  });
});

test("Postgres route repository keeps graduated routing behind the fork gate", async () => {
  const database: QueryClient = {
    query: async <Row>() =>
      [
        {
          curve_address: "0x0000000000000000000000000000000000000002",
          lifecycle_status: "graduated",
        },
      ] as unknown as readonly Row[],
  };
  const repository = new PostgresRouteRepository(database, {
    46_630: {
      v4: {
        poolManager: address,
        positionManager: address,
        universalRouter: address,
        permit2: address,
        stateView: address,
        quoter: address,
      },
      hook: address,
      lpFee: 0,
      tickSpacing: 60,
      postGraduationExecutable: false,
    },
  });

  const route = await repository.resolve(46_630, address);
  assert.equal(route?.venue, "uniswap-v4");
  assert.equal(route?.executable, false);
  assert.equal(
    route?.venue === "uniswap-v4" && route.unavailableReason,
    "Post-graduation routing has not passed fork verification",
  );
});

test("Postgres route repository opens a fork-verified graduated route with its pool key", async () => {
  const token = "0x0000000000000000000000000000000000000003" as Address;
  const hook = "0x0000000000000000000000000000000000000004" as Address;
  const database: QueryClient = {
    query: async <Row>() =>
      [
        {
          curve_address: "0x0000000000000000000000000000000000000002",
          lifecycle_status: "graduated",
        },
      ] as unknown as readonly Row[],
  };
  const network = {
    v4: {
      poolManager: address,
      positionManager: address,
      universalRouter: address,
      permit2: address,
      stateView: address,
      quoter: address,
    },
    hook,
    lpFee: 0,
    tickSpacing: 60,
    postGraduationExecutable: true,
  };
  const route = await new PostgresRouteRepository(database, { 46_630: network }).resolve(
    46_630,
    token,
  );
  assert.equal(route?.executable, true);
  assert.deepEqual(route?.venue === "uniswap-v4" && route.poolKey, {
    currency0: "0x0000000000000000000000000000000000000000",
    currency1: token,
    fee: 0,
    tickSpacing: 60,
    hooks: hook,
  });

  const noQuoter = await new PostgresRouteRepository(database, {
    46_630: { ...network, v4: { ...network.v4, quoter: `0x${"0".repeat(40)}` as Address } },
  }).resolve(46_630, token);
  assert.equal(noQuoter?.executable, false);
});

test("Robinhood quote simulator prices graduated tokens with the V4 Quoter", async () => {
  const curve = "0x0000000000000000000000000000000000000002" as Address;
  const token = "0x0000000000000000000000000000000000000003" as Address;
  const calls: { functionName: string; args?: readonly unknown[] }[] = [];
  const client = {
    readContract: async (request: {
      readonly functionName: string;
      readonly args?: readonly unknown[];
    }) => {
      calls.push(request);
      if (request.functionName === "quoteExactInputSingle") return [9_800n, 120_000n];
      if (request.functionName === "creatorFeeBps") return 100;
      throw new Error("Unexpected contract read");
    },
  };
  const poolKey = {
    currency0: "0x0000000000000000000000000000000000000000" as Address,
    currency1: token,
    fee: 0,
    tickSpacing: 60,
    hooks: address,
  };
  const simulator = new RobinhoodQuoteSimulator(client, {
    resolve: async () => ({
      venue: "uniswap-v4",
      token,
      curve,
      poolManager: address,
      universalRouter: address,
      permit2: address,
      quoter: address,
      hook: address,
      poolKey,
      executable: true,
      unavailableReason: null,
    }),
  });

  const buy = await simulator.simulate({ ...quoteRequest(10_000n), token });
  assert.equal(buy.ok && buy.quote.amountOut, 9_800n);
  assert.equal(buy.ok && buy.quote.protocolFee, 100n);
  assert.equal(buy.ok && buy.quote.creatorFee, 100n);
  assert.equal(buy.ok && buy.quote.limits.minimumOut, 9_702n);
  assert.equal(buy.ok && buy.quote.execution?.zeroForOne, true);
  assert.deepEqual(buy.ok && buy.quote.execution?.poolKey, poolKey);
  assert.deepEqual(calls[0]?.args, [
    { poolKey, zeroForOne: true, exactAmount: 10_000n, hookData: "0x" },
  ]);

  const sell = await simulator.simulate({ ...quoteRequest(10_000n), token, side: "sell" });
  // 9 800 net = 10 000 gross minus 2% hook fees.
  assert.equal(sell.ok && sell.quote.protocolFee, 100n);
  assert.equal(sell.ok && sell.quote.execution?.zeroForOne, false);
});

test("Robinhood quote simulator maps curve fees, limits, and recipient protection", async () => {
  const curve = "0x0000000000000000000000000000000000000002" as Address;
  const token = "0x0000000000000000000000000000000000000003" as Address;
  const client = {
    readContract: async ({ functionName }: { readonly functionName: string }) => {
      if (functionName === "quoteBuy") return [100n, 2n, 1n, 3n, 90n];
      if (functionName === "protection") return [`0x${"1".repeat(64)}`, 300n, 100n, 200n];
      if (functionName === "token") return token;
      if (functionName === "purchasedDuringProtection") return 50n;
      if (functionName === "launchedAt") return BigInt(Math.floor(Date.now() / 1_000));
      if (functionName === "totalSupply") return 10_000n;
      throw new Error("Unexpected contract read");
    },
  };
  const simulator = new RobinhoodQuoteSimulator(client, {
    resolve: async () => ({ venue: "curve", token, curve, executable: true }),
  });

  const result = await simulator.simulate({ ...quoteRequest(100n), token });
  assert.equal(result.ok && result.quote.amountIn, 90n);
  assert.equal(result.ok && result.quote.limits.maximumInput, 90n);
  assert.equal(result.ok && result.quote.limits.minimumOut, 99n);
  assert.equal(result.ok && result.quote.limits.remainingWalletAllowance, 150n);
  assert.equal(result.ok && result.quote.protectionTax, 3n);
  assert.equal(result.ok && result.quote.willRevert, false);
});

test("Robinhood quote simulator mirrors the protection window and explains a limit", async () => {
  const curve = "0x0000000000000000000000000000000000000002" as Address;
  const token = "0x0000000000000000000000000000000000000003" as Address;
  const now = BigInt(Math.floor(Date.now() / 1_000));
  const simulatorFor = (launchedAt: bigint, policyId = `0x${"1".repeat(64)}`) =>
    new RobinhoodQuoteSimulator(
      {
        readContract: async ({ functionName }: { readonly functionName: string }) => {
          if (functionName === "quoteBuy") return [500n * 10n ** 18n, 2n, 1n, 0n, 100n];
          if (functionName === "protection") return [policyId, 300n, 100n, 200n];
          if (functionName === "launchedAt") return launchedAt;
          if (functionName === "token") return token;
          if (functionName === "purchasedDuringProtection") return 0n;
          if (functionName === "totalSupply") return 10_000n * 10n ** 18n;
          throw new Error("Unexpected contract read");
        },
      },
      { resolve: async () => ({ venue: "curve", token, curve, executable: true }) },
    );

  const active = await simulatorFor(now).simulate({ ...quoteRequest(100n), token });
  assert.equal(active.ok && active.quote.willRevert, true);
  assert.match(active.ok ? (active.quote.revertReason ?? "") : "", /at most 100 tokens per buy/u);

  const expired = await simulatorFor(now - 301n).simulate({ ...quoteRequest(100n), token });
  assert.equal(expired.ok && expired.quote.willRevert, false);
  assert.equal(expired.ok && expired.quote.limits.remainingWalletAllowance, null);

  const noPolicy = await simulatorFor(now, `0x${"0".repeat(64)}`).simulate({
    ...quoteRequest(100n),
    token,
  });
  assert.equal(noPolicy.ok && noPolicy.quote.willRevert, false);
});

test("Robinhood quote simulator fails closed for RPC and post-graduation routes", async () => {
  const failedRpc = new RobinhoodQuoteSimulator(
    { readContract: async () => Promise.reject(new Error("RPC offline")) },
    { resolve: async () => ({ venue: "curve", token: address, curve: address, executable: true }) },
  );
  const unavailableRoute = new RobinhoodQuoteSimulator(
    { readContract: async () => 0n },
    {
      resolve: async () => ({
        venue: "uniswap-v4",
        token: address,
        poolManager: address,
        universalRouter: address,
        permit2: address,
        quoter: address,
        curve: address,
        poolKey: { currency0: address, currency1: address, fee: 0, tickSpacing: 60, hooks: address },
        hook: address,
        executable: false,
        unavailableReason: "Fork verification is pending",
      }),
    },
  );

  const rpcResult = await failedRpc.simulate(quoteRequest(1n));
  const routeResult = await unavailableRoute.simulate(quoteRequest(1n));
  assert.equal(!rpcResult.ok && rpcResult.code, "rpc-read-failed");
  assert.equal(!rpcResult.ok && rpcResult.retryable, true);
  assert.equal(!routeResult.ok && routeResult.code, "route-unavailable");
  assert.equal(!routeResult.ok && routeResult.retryable, false);
});

test("health status reflects the least healthy dependency", async () => {
  const checkedAt = new Date("2026-11-21T00:00:00.000Z");
  const service = new HealthService([
    { check: async () => ({ name: "database", status: "healthy", message: "Ready", checkedAt }) },
    { check: async () => ({ name: "rpc", status: "degraded", message: "Lagging", checkedAt }) },
  ]);
  assert.equal((await service.check()).status, "degraded");
});

test("identity service verifies only active non-revoked attestations", async () => {
  const expiresAt = new Date("2026-12-01T00:00:00.000Z");
  const service = new IdentityService(
    {
      findByAccount: async () => ({
        chainId: 46_630,
        account: address,
        attestationId: `0x${"a".repeat(64)}`,
        expiresAt,
        revoked: false,
      }),
    },
    () => new Date("2026-11-21T00:00:00.000Z"),
  );

  const result = await service.get(46_630, address);
  assert.equal(result.ok && result.data.status, "verified");
  assert.equal(result.ok && result.data.reason, "active");
});

test("identity service reports expired and missing attestations without false verification", async () => {
  const expired = new IdentityService(
    {
      findByAccount: async () => ({
        chainId: 46_630,
        account: address,
        attestationId: `0x${"b".repeat(64)}`,
        expiresAt: new Date("2026-11-20T00:00:00.000Z"),
        revoked: false,
      }),
    },
    () => new Date("2026-11-21T00:00:00.000Z"),
  );
  const missing = new IdentityService({ findByAccount: async () => null });

  const expiredResult = await expired.get(46_630, address);
  const missingResult = await missing.get(46_630, address);
  assert.equal(expiredResult.ok && expiredResult.data.reason, "expired");
  assert.equal(missingResult.ok && missingResult.data.reason, "not-attested");
});

test("HTTP identity route validates chain and returns explicit unverified state", async () => {
  const handler = createBackendHandler(httpServices());
  const response = await handler(
    new Request(`https://backend.topblast.example/v1/identities/${address}?chainId=46630`),
  );
  const body = (await response.json()) as {
    readonly data: { readonly status: string; readonly reason: string };
  };

  assert.equal(response.status, 200);
  assert.equal(body.data.status, "unverified");
  assert.equal(body.data.reason, "not-attested");
});

test("Postgres identity repository maps the current indexed attestation", async () => {
  const database: QueryClient = {
    query: async <Row>() =>
      [
        {
          chain_id: 46_630,
          account_address: address,
          attestation_id: `0x${"c".repeat(64)}`,
          expires_at: "2026-12-01T00:00:00.000Z",
          revoked: false,
        },
      ] as unknown as readonly Row[],
  };
  const repository = new PostgresIdentityRepository(database);
  const identity = await repository.findByAccount(46_630, address);

  assert.equal(identity?.chainId, 46_630);
  assert.deepEqual(identity?.expiresAt, new Date("2026-12-01T00:00:00.000Z"));
  assert.equal(identity?.revoked, false);
});

test("Postgres market repository preserves empty overview and maps the trade feed", async () => {
  let query = 0;
  const database: QueryClient = {
    query: async <Row>() => {
      query += 1;
      return (query === 1
        ? [{ tokens_launched: "0", trades_24h: "0", volume_24h: "0" }]
        : [
            {
              token_address: address,
              side: "buy",
              native_amount: "1000000000000000",
              token_amount: "2000000000000000000",
              recipient_address: address,
              transaction_hash: `0x${"e".repeat(64)}`,
              block_timestamp: "2026-11-21T00:00:00.000Z",
            },
          ]) as unknown as readonly Row[];
    },
  };
  const repository = new PostgresMarketRepository(database);

  assert.deepEqual(await repository.overview(46_630), {
    tokensLaunched: 0,
    trades24h: 0,
    volume24h: 0n,
  });
  const trades = await repository.recentTrades(46_630, 20);
  assert.equal(trades[0]?.side, "buy");
  assert.equal(trades[0]?.nativeAmount, 1_000_000_000_000_000n);
  assert.deepEqual(trades[0]?.blockTimestamp, new Date("2026-11-21T00:00:00.000Z"));
});

test("token security service exposes fixed code and indexed LP burn separately", async () => {
  const service = new TokenSecurityService({
    findByToken: async () => ({
      token: address,
      lpDisposition: "burned",
      lpTransactionHash: `0x${"d".repeat(64)}`,
    }),
  });
  const result = await service.get(46_630, address);

  assert.equal(result.ok && result.data.tokenCode, "non-upgradeable");
  assert.equal(result.ok && result.data.lpDisposition, "burned");
});

test("Postgres token repository maps chain economics and graduation time", async () => {
  const database: QueryClient = {
    query: async <Row>() =>
      [
        {
          chain_id: 46_630,
          token_address: address,
          curve_address: "0x0000000000000000000000000000000000000002",
          creator_address: "0x0000000000000000000000000000000000000003",
          name: "Top Cat",
          symbol: "TCAT",
          metadata_uri: "ipfs://top-cat",
          metadata_hash: `0x${"a".repeat(64)}`,
          image_hash: `0x${"b".repeat(64)}`,
          lifecycle_status: "graduating",
          native_raised: "100000000000000000",
          launch_transaction_hash: `0x${"c".repeat(64)}`,
          launch_block: "100",
          graduation_started_at: "2026-11-21T00:00:00.000Z",
        },
      ] as unknown as readonly Row[],
  };
  const repository = new PostgresTokenRepository(database);
  const token = await repository.findByAddress(46_630, address);

  assert.equal(token?.graduationThreshold, 100_000_000_000_000_000n);
  assert.deepEqual(token?.graduationStartedAt, new Date("2026-11-21T00:00:00.000Z"));
  assert.equal(token?.lifecycle, "graduating");
});

test("HTTP handler validates Robinhood network and preserves an empty token list", async () => {
  const handler = createBackendHandler(httpServices());
  const invalid = await handler(
    new Request("https://backend.topblast.example/v1/tokens?chainId=1"),
  );
  const empty = await handler(
    new Request("https://backend.topblast.example/v1/tokens?chainId=46630", {
      headers: { "x-request-id": "request-1" },
    }),
  );

  assert.equal(invalid.status, 400);
  assert.equal(empty.status, 200);
  assert.deepEqual(await empty.json(), { ok: true, data: [], requestId: "request-1" });
});

test("HTTP handler rejects unsafe quote amounts before simulation", async () => {
  const handler = createBackendHandler(httpServices());
  const response = await handler(
    new Request("https://backend.topblast.example/v1/quotes", {
      method: "POST",
      headers: { "content-type": "application/json", "x-request-id": "request-2" },
      body: JSON.stringify({
        chainId: 46_630,
        token: address,
        sender: address,
        recipient: address,
        side: "buy",
        amountIn: 1,
        slippageBps: 100,
      }),
    }),
  );
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.deepEqual(body, {
    ok: false,
    error: {
      code: "invalid-request",
      message: "Input amount must be a positive integer string",
      retryable: false,
      details: [],
      requestId: "request-2",
    },
  });
});

function quoteRequest(amountIn: bigint): QuoteRequest {
  return {
    chainId: 46_630,
    token: address,
    sender: address,
    recipient: "0x0000000000000000000000000000000000000002",
    side: "buy",
    amountIn,
    slippageBps: 100,
  };
}

function quoteResponse(): QuoteResponse {
  return {
    amountIn: 1n,
    amountOut: 2n,
    protocolFee: 0n,
    creatorFee: 0n,
    protectionTax: 0n,
    limits: { minimumOut: 1n, maximumInput: null, remainingWalletAllowance: null },
    willRevert: false,
    revertReason: null,
  };
}

function httpServices(): BackendServices {
  return {
    health: {
      check: async () => ({ status: "healthy", dependencies: [] }),
    },
    identities: {
      get: async (_chainId, account) => ({
        ok: true,
        data: {
          account,
          status: "unverified",
          reason: "not-attested",
          attestationId: null,
          expiresAt: null,
        },
      }),
    },
    market: {
      overview: async () => ({
        ok: true,
        data: { tokensLaunched: 0, trades24h: 0, volume24h: 0n },
      }),
      recentTrades: async () => ({ ok: true, data: [] }),
    },
    quotes: {
      quote: async () => ({ ok: true, data: quoteResponse() }),
    },
    routes: {
      resolve: async () => ({
        ok: false,
        error: {
          code: "not-found",
          message: "No route",
          retryable: false,
          details: [],
        },
      }),
    },
    tokens: {
      get: async () => ({
        ok: false,
        error: {
          code: "not-found",
          message: "No token",
          retryable: false,
          details: [],
        },
      }),
      list: async () => ({ ok: true, data: [] }),
    },
    tokenSecurity: {
      get: async (_chainId, token) => ({
        ok: true,
        data: {
          token,
          tokenCode: "non-upgradeable",
          lpDisposition: null,
          lpTransactionHash: null,
        },
      }),
    },
  };
}
