export const serviceName = "topblast-gateway";

const routes = [
  { method: "GET", pattern: /^\/v1\/health$/u },
  { method: "GET", pattern: /^\/v1\/auth\/x\/callback$/u },
  { method: "GET", pattern: /^\/v1\/tokens(?:\/0x[a-fA-F0-9]{40})?$/u },
  {
    method: "GET",
    pattern: /^\/v1\/tokens\/0x[a-fA-F0-9]{40}\/(?:route|pool|metadata|security)$/u,
  },
  { method: "GET", pattern: /^\/v1\/identities\/0x[a-fA-F0-9]{40}$/u },
  { method: "GET", pattern: /^\/v1\/market\/(?:overview|trades)$/u },
  { method: "GET", pattern: /^\/v1\/ntt\/transfers$/u },
  { method: "GET", pattern: /^\/v1\/feed$/u },
  { method: "POST", pattern: /^\/v1\/quotes$/u },
  {
    method: "POST",
    pattern: /^\/v1\/(?:auth\/x\/start|auth\/x\/attestation(?:\/challenge)?|metadata)$/u,
  },
];

export function createGateway(options) {
  const configuration = validateOptions(options);

  return async function gateway(request) {
    const requestId = request.headers.get("x-request-id") ?? configuration.createRequestId();
    const origin = request.headers.get("origin");
    const corsHeaders = cors(origin, configuration.allowedOrigins);
    if (corsHeaders === null) return errorResponse(403, "origin-not-allowed", requestId);
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers: corsHeaders });

    const incomingUrl = new URL(request.url);
    if (!isAllowedRoute(request.method, incomingUrl.pathname)) {
      return errorResponse(404, "route-not-found", requestId, corsHeaders);
    }

    try {
      const upstreamUrl = new URL(
        `${incomingUrl.pathname}${incomingUrl.search}`,
        configuration.url,
      );
      const upstream = await configuration.fetch(upstreamUrl, {
        method: request.method,
        headers: upstreamHeaders(request.headers, requestId),
        body: requestBody(request),
        signal: AbortSignal.timeout(configuration.timeoutMs),
        // Pass upstream redirects (such as the X OAuth callback) to the browser instead
        // of following them here and proxying the target page under the API domain.
        redirect: "manual",
        duplex: "half",
      });
      return proxyResponse(upstream, requestId, corsHeaders);
    } catch (error) {
      const timeout = error instanceof Error && error.name === "TimeoutError";
      return errorResponse(
        timeout ? 504 : 502,
        timeout ? "upstream-timeout" : "upstream-unavailable",
        requestId,
        corsHeaders,
      );
    }
  };
}

function requestBody(request) {
  return request.method === "GET" || request.method === "HEAD" ? null : request.body;
}

function validateOptions(options) {
  const url = new URL(normalizeHttpUrl(options.upstreamBaseUrl));
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Gateway upstream must use HTTP or HTTPS");
  }
  if (
    !Number.isInteger(options.timeoutMs) ||
    options.timeoutMs < 100 ||
    options.timeoutMs > 30_000
  ) {
    throw new Error("Gateway timeout must be between 100 and 30,000 milliseconds");
  }
  return {
    url,
    timeoutMs: options.timeoutMs,
    allowedOrigins: new Set(options.allowedOrigins),
    fetch: options.fetch ?? globalThis.fetch,
    createRequestId: options.createRequestId ?? (() => crypto.randomUUID()),
  };
}

function normalizeHttpUrl(value) {
  return /^https?:\/\//u.test(value) ? value : `http://${value}`;
}

function isAllowedRoute(method, pathname) {
  return routes.some((route) => route.method === method && route.pattern.test(pathname));
}

function cors(origin, allowedOrigins) {
  if (origin === null) return new Headers();
  if (!allowedOrigins.has(origin)) return null;
  return new Headers({
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type, x-request-id",
    vary: "origin",
  });
}

function upstreamHeaders(incoming, requestId) {
  const headers = new Headers({ "x-request-id": requestId });
  const contentType = incoming.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  const authorization = incoming.get("authorization");
  if (authorization) headers.set("authorization", authorization);
  return headers;
}

function proxyResponse(upstream, requestId, corsHeaders) {
  const headers = new Headers(corsHeaders);
  headers.set("content-type", upstream.headers.get("content-type") ?? "application/json");
  headers.set("x-request-id", requestId);
  headers.set("cache-control", upstream.headers.get("cache-control") ?? "no-store");
  const location = upstream.headers.get("location");
  if (location) headers.set("location", location);
  return new Response(upstream.body, { status: upstream.status, headers });
}

function errorResponse(status, code, requestId, additionalHeaders = new Headers()) {
  const headers = new Headers(additionalHeaders);
  headers.set("content-type", "application/json");
  headers.set("cache-control", "no-store");
  headers.set("x-request-id", requestId);
  return Response.json(
    { ok: false, error: { code, message: errorMessage(code), requestId } },
    { status, headers },
  );
}

function errorMessage(code) {
  const messages = {
    "origin-not-allowed": "This website is not allowed to access Topblast",
    "route-not-found": "The requested API route does not exist",
    "upstream-timeout": "Topblast is taking too long to respond. Please try again",
    "upstream-unavailable": "Topblast is temporarily unavailable. Please try again",
  };
  return messages[code];
}
