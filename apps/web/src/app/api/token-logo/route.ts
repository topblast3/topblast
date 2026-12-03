import { lookup } from "node:dns/promises";

import {
  detectTokenLogoType,
  isBlockedAddress,
  maxTokenLogoBytes,
  parseTokenLogoUrl,
} from "../../../token-logo-state";

const maxRedirects = 3;
const timeoutMs = 10_000;
const noStore = { "Cache-Control": "no-store, max-age=0" } as const;

/**
 * Fetches a token logo from a public HTTPS link for the launch form, so links work
 * even when the image host does not allow cross-origin requests. Only public hosts
 * are reached, the size is capped, and the bytes must really be an accepted image.
 */
export async function POST(request: Request): Promise<Response> {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") {
    return failure(403, "Forbidden.");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return failure(400, "Send the image link as JSON.");
  }
  const raw = typeof body === "object" && body !== null && "url" in body ? body.url : null;
  const requested = typeof raw === "string" ? parseTokenLogoUrl(raw) : null;
  if (requested === null) return failure(400, "Use a complete HTTPS image link.");
  let url: URL = requested;

  const signal = AbortSignal.timeout(timeoutMs);
  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const host = await checkHost(url.hostname);
      if (host === "unresolved") return failure(400, "The image host could not be found.");
      if (host === "private") return failure(400, "This link points to a private address.");
      const response: Response = await fetch(url, {
        redirect: "manual",
        signal,
        headers: { accept: "image/png,image/jpeg,image/webp,image/gif" },
      });

      if (response.status >= 300 && response.status < 400) {
        const next: string | null = response.headers.get("location");
        const nextUrl: URL | null = next ? parseTokenLogoUrl(new URL(next, url).toString()) : null;
        if (nextUrl === null) return failure(400, "The link redirects to an unsupported address.");
        url = nextUrl;
        continue;
      }
      if (!response.ok || response.body === null) {
        return failure(400, `The image host answered with status ${response.status}.`);
      }

      const declared = Number(response.headers.get("content-length") ?? "0");
      if (declared > maxTokenLogoBytes) return failure(400, "Keep the token logo below 2 MB.");

      const bytes = await readCapped(response.body);
      if (bytes === null) return failure(400, "Keep the token logo below 2 MB.");
      const type = detectTokenLogoType(bytes);
      if (type === null) return failure(400, "The link is not a PNG, JPEG, WebP, or GIF image.");

      return new Response(bytes, {
        headers: {
          ...noStore,
          "Content-Type": type,
          "X-Content-Type-Options": "nosniff",
          "X-Token-Logo-Url": url.toString(),
        },
      });
    }
    return failure(400, "The link redirects too many times.");
  } catch {
    return failure(
      400,
      signal.aborted ? "The image link timed out." : "The image could not be loaded.",
    );
  }
}

async function checkHost(hostname: string): Promise<"public" | "private" | "unresolved"> {
  try {
    const addresses = await lookup(hostname.replace(/^\[|\]$/gu, ""), {
      all: true,
      verbatim: true,
    });
    if (addresses.length === 0) return "unresolved";
    return addresses.some(({ address }) => isBlockedAddress(address)) ? "private" : "public";
  } catch {
    return "unresolved";
  }
}

async function readCapped(stream: ReadableStream<Uint8Array>): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxTokenLogoBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function failure(status: number, message: string): Response {
  return Response.json({ error: { message } }, { status, headers: noStore });
}
