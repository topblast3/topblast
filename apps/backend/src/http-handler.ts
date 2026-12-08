import { isSupportedChainId, type Address, type QuoteRequest } from "@topblast/shared";

import type { ApiError, ApiResult } from "./api-result.js";
import type { HealthService } from "./health-service.js";
import type { IdentityService } from "./identity-service.js";
import type { MarketService } from "./market-service.js";
import type { NttTransferService } from "./ntt-transfer-service.js";
import type { QuoteService } from "./quote-service.js";
import type { RouteService } from "./route-service.js";
import type { TokenListMode, TokenService } from "./token-service.js";
import type { TokenSecurityService } from "./token-security-service.js";

export interface BackendServices {
  readonly health: Pick<HealthService, "check">;
  readonly identities: Pick<IdentityService, "get">;
  readonly market: Pick<MarketService, "overview" | "recentTrades">;
  readonly quotes: Pick<QuoteService, "quote">;
  readonly routes: Pick<RouteService, "resolve">;
  readonly tokens: Pick<TokenService, "get" | "list">;
  readonly tokenSecurity: Pick<TokenSecurityService, "get">;
  readonly nttTransfers?: Pick<NttTransferService, "list">;
}

export function createBackendHandler(services: BackendServices) {
  return async function handle(request: Request): Promise<Response> {
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    try {
      return await dispatch(request, requestId, services);
    } catch {
      return errorResponse(
        500,
        {
          code: "service-unavailable",
          message: "Topblast is temporarily unavailable. Please try again",
          retryable: true,
          details: [],
        },
        requestId,
      );
    }
  };
}

async function dispatch(
  request: Request,
  requestId: string,
  services: BackendServices,
): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/v1/health") {
    return successResponse(await services.health.check(), requestId);
  }
  if (request.method === "GET" && url.pathname === "/v1/tokens") {
    const chainId = parseChainId(url.searchParams.get("chainId"));
    const limit = parseLimit(url.searchParams.get("limit"));
    const mode = parseListMode(url.searchParams.get("mode"));
    if (!chainId.ok) return invalidResponse(chainId.message, requestId);
    if (!limit.ok) return invalidResponse(limit.message, requestId);
    if (!mode.ok) return invalidResponse(mode.message, requestId);
    return resultResponse(
      await services.tokens.list(
        chainId.value,
        limit.value,
        url.searchParams.get("cursor"),
        mode.value,
      ),
      requestId,
    );
  }
  if (request.method === "GET" && url.pathname === "/v1/ntt/transfers") {
    const limit = parseLimit(url.searchParams.get("limit"));
    const token = optionalAddress(url.searchParams.get("token"), "Token");
    const sender = optionalAddress(url.searchParams.get("sender"), "Sender");
    if (!limit.ok) return invalidResponse(limit.message, requestId);
    if (!token.ok) return invalidResponse(token.message, requestId);
    if (!sender.ok) return invalidResponse(sender.message, requestId);
    if (!services.nttTransfers) {
      return errorResponse(
        404,
        {
          code: "not-found",
          message: "Multichain bridging is not available yet",
          retryable: false,
          details: [],
        },
        requestId,
      );
    }
    return resultResponse(
      await services.nttTransfers.list({
        token: token.value,
        sender: sender.value,
        limit: limit.value,
      }),
      requestId,
    );
  }
  if (request.method === "GET" && url.pathname === "/v1/market/overview") {
    const chainId = parseChainId(url.searchParams.get("chainId"));
    if (!chainId.ok) return invalidResponse(chainId.message, requestId);
    return resultResponse(await services.market.overview(chainId.value), requestId);
  }
  if (request.method === "GET" && url.pathname === "/v1/market/trades") {
    const chainId = parseChainId(url.searchParams.get("chainId"));
    const limit = parseLimit(url.searchParams.get("limit"));
    if (!chainId.ok) return invalidResponse(chainId.message, requestId);
    if (!limit.ok) return invalidResponse(limit.message, requestId);
    const token = url.searchParams.get("token");
    if (token !== null && !/^0x[a-fA-F0-9]{40}$/u.test(token)) {
      return invalidResponse("Token must be a 20-byte hexadecimal address", requestId);
    }
    return resultResponse(
      await services.market.recentTrades(chainId.value, limit.value, token as Address | null),
      requestId,
    );
  }
  const tokenRoute = parseTokenRoute(url.pathname);
  if (request.method === "GET" && tokenRoute !== null) {
    const chainId = parseChainId(url.searchParams.get("chainId"));
    if (!chainId.ok) return invalidResponse(chainId.message, requestId);
    if (tokenRoute.resource === "token") {
      return resultResponse(
        await services.tokens.get(chainId.value, tokenRoute.address),
        requestId,
      );
    }
    if (tokenRoute.resource === "security") {
      return resultResponse(
        await services.tokenSecurity.get(chainId.value, tokenRoute.address),
        requestId,
      );
    }
    return resultResponse(
      await services.routes.resolve(chainId.value, tokenRoute.address),
      requestId,
    );
  }
  const identityAddress = parseIdentityRoute(url.pathname);
  if (request.method === "GET" && identityAddress !== null) {
    const chainId = parseChainId(url.searchParams.get("chainId"));
    if (!chainId.ok) return invalidResponse(chainId.message, requestId);
    return resultResponse(await services.identities.get(chainId.value, identityAddress), requestId);
  }
  if (request.method === "POST" && url.pathname === "/v1/quotes") {
    const quote = await parseQuoteRequest(request);
    if (!quote.ok) return invalidResponse(quote.message, requestId);
    return resultResponse(await services.quotes.quote(quote.value), requestId);
  }
  return errorResponse(
    404,
    {
      code: "not-found",
      message: "The requested API route does not exist",
      retryable: false,
      details: [],
    },
    requestId,
  );
}

function parseIdentityRoute(pathname: string): Address | null {
  const match = /^\/v1\/identities\/(0x[a-fA-F0-9]{40})$/u.exec(pathname);
  return match?.[1] ? (match[1] as Address) : null;
}

function parseTokenRoute(
  pathname: string,
): { readonly address: Address; readonly resource: "token" | "route" | "security" } | null {
  const match = /^\/v1\/tokens\/(0x[a-fA-F0-9]{40})(?:\/(route|security))?$/u.exec(pathname);
  if (!match?.[1]) return null;
  return {
    address: match[1] as Address,
    resource: match[2] === "route" ? "route" : match[2] === "security" ? "security" : "token",
  };
}

async function parseQuoteRequest(request: Request): Promise<ParseResult<QuoteRequest>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return parseFailure("Request body must be valid JSON");
  }
  if (!isRecord(body)) return parseFailure("Request body must be an object");

  const token = parseAddress(body.token, "Token");
  const sender = parseAddress(body.sender, "Sender");
  const recipient = parseAddress(body.recipient, "Recipient");
  if (!token.ok) return token;
  if (!sender.ok) return sender;
  if (!recipient.ok) return recipient;
  const chainId = typeof body.chainId === "number" ? body.chainId : Number.NaN;
  if (!Number.isSafeInteger(chainId) || !isSupportedChainId(chainId)) {
    return parseFailure("Chain ID must be a supported Topblast chain");
  }
  if (body.side !== "buy" && body.side !== "sell") {
    return parseFailure("Trade side must be buy or sell");
  }

  const amountIn = parsePositiveInteger(body.amountIn, "Input amount");
  if (!amountIn.ok) return amountIn;
  if (typeof body.slippageBps !== "number" || !Number.isSafeInteger(body.slippageBps)) {
    return parseFailure("Slippage must be an integer");
  }
  return {
    ok: true,
    value: {
      chainId: chainId as 4_663 | 46_630 | 99_901 | 99_801,
      token: token.value,
      sender: sender.value,
      recipient: recipient.value,
      side: body.side,
      amountIn: amountIn.value,
      slippageBps: body.slippageBps,
    },
  };
}

function parseChainId(value: string | null): ParseResult<number> {
  const chainId = Number(value);
  if (value === null || !Number.isSafeInteger(chainId) || !isSupportedChainId(chainId)) {
    return parseFailure("Chain ID must be a supported Topblast chain");
  }
  return { ok: true, value: chainId };
}

function parseLimit(value: string | null): ParseResult<number> {
  if (value === null) return { ok: true, value: 20 };
  const limit = Number(value);
  if (!Number.isSafeInteger(limit)) return parseFailure("List limit must be an integer");
  return { ok: true, value: limit };
}

function parseListMode(value: string | null): ParseResult<TokenListMode> {
  if (value === null || value === "all") return { ok: true, value: "all" };
  if (value === "ntt" || value === "single") return { ok: true, value };
  return parseFailure("List mode must be all, ntt or single");
}

function optionalAddress(value: string | null, label: string): ParseResult<Address | null> {
  if (value === null) return { ok: true, value: null };
  return parseAddress(value, label);
}

function parseAddress(value: unknown, label: string): ParseResult<Address> {
  if (typeof value !== "string" || !/^0x[a-fA-F0-9]{40}$/u.test(value)) {
    return parseFailure(`${label} must be a valid address`);
  }
  return { ok: true, value: value as Address };
}

function parsePositiveInteger(value: unknown, label: string): ParseResult<bigint> {
  if (typeof value !== "string" || !/^[1-9][0-9]*$/u.test(value)) {
    return parseFailure(`${label} must be a positive integer string`);
  }
  return { ok: true, value: BigInt(value) };
}

function resultResponse<T>(result: ApiResult<T>, requestId: string): Response {
  if (result.ok) return successResponse(result.data, requestId);
  const status = result.error.code === "not-found" ? 404 : 422;
  return errorResponse(status, result.error, requestId);
}

function successResponse(data: unknown, requestId: string): Response {
  return jsonResponse(200, { ok: true, data, requestId }, requestId);
}

function invalidResponse(message: string, requestId: string): Response {
  return errorResponse(
    400,
    { code: "invalid-request", message, retryable: false, details: [] },
    requestId,
  );
}

function errorResponse(status: number, error: ApiError, requestId: string): Response {
  return jsonResponse(status, { ok: false, error: { ...error, requestId } }, requestId);
}

function jsonResponse(status: number, body: unknown, requestId: string): Response {
  return new Response(JSON.stringify(body, jsonValue), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-request-id": requestId,
    },
  });
}

function jsonValue(_key: string, value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  return value;
}

type ParseResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

function parseFailure(message: string): ParseResult<never> {
  return { ok: false, message };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
