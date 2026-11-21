import { createServer } from "node:http";

import { createGateway } from "./index.mjs";

const port = positiveInteger(process.env.PORT, 3_000);
const handler = createGateway({
  upstreamBaseUrl: required("BACKEND_API_URL"),
  timeoutMs: positiveInteger(process.env.GATEWAY_TIMEOUT_MS, 10_000),
  allowedOrigins: required("ALLOWED_ORIGINS")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
});

const server = createServer((request, response) => {
  void serve(request, response);
});
server.listen(port, "0.0.0.0", () => console.log(`Topblast gateway listening on port ${port}`));

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}

async function serve(incoming, outgoing) {
  try {
    const method = incoming.method ?? "GET";
    const chunks = [];
    for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
    const request = new Request(`http://127.0.0.1:${port}${incoming.url ?? "/"}`, {
      method,
      headers: incoming.headers,
      ...(chunks.length > 0 ? { body: Buffer.concat(chunks), duplex: "half" } : {}),
    });
    const result = await handler(request);
    outgoing.writeHead(result.status, Object.fromEntries(result.headers.entries()));
    outgoing.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    outgoing.writeHead(500, { "content-type": "application/json" });
    outgoing.end(JSON.stringify({ ok: false, error: { code: "service-unavailable" } }));
  }
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function positiveInteger(raw, fallback) {
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error("Port and timeout must be positive integers");
  return value;
}
