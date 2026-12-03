import { detectTokenLogoType, ipfsCid, maxTokenLogoBytes } from "../../../../token-logo-state";

const maxMetadataBytes = 64_000;
const timeoutMs = 10_000;
const cache = new Map<string, { readonly bytes: Uint8Array; readonly type: string }>();
const maxCacheEntries = 300;

/**
 * Serves a token logo from its metadata CID: reads the metadata JSON from IPFS, then
 * the `image` it points to. Both are content-addressed, so responses cache for a year.
 * The IPFS gateway comes from the server-only IPFS_GATEWAY_URL (a Pinata dedicated
 * gateway works); without it the public ipfs.io gateway is used.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ cid: string }> },
): Promise<Response> {
  const { cid: rawCid } = await context.params;
  const metadataCid = ipfsCid(`ipfs://${rawCid}`);
  if (metadataCid === null) return notFound();

  const cached = cache.get(metadataCid);
  if (cached) return imageResponse(cached.bytes, cached.type);

  try {
    const metadataBytes = await readIpfs(metadataCid, maxMetadataBytes);
    if (metadataBytes === null) return notFound();
    const metadata: unknown = JSON.parse(new TextDecoder().decode(metadataBytes));
    const imageCid =
      typeof metadata === "object" && metadata !== null && "image" in metadata
        ? ipfsCid(metadata.image)
        : null;
    if (imageCid === null) return notFound();

    const bytes = await readIpfs(imageCid, maxTokenLogoBytes);
    const type = bytes === null ? null : detectTokenLogoType(bytes);
    if (bytes === null || type === null) return notFound();

    if (cache.size >= maxCacheEntries) cache.delete(cache.keys().next().value as string);
    cache.set(metadataCid, { bytes, type });
    return imageResponse(bytes, type);
  } catch {
    return new Response(null, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}

function gatewayBase(): string {
  const configured = process.env.IPFS_GATEWAY_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured.includes("://") ? configured : `https://${configured}`);
      if (url.protocol === "https:") return url.origin;
    } catch {
      // Fall through to the public gateway.
    }
  }
  return "https://ipfs.io";
}

async function readIpfs(cid: string, maxBytes: number): Promise<Uint8Array | null> {
  const response = await fetch(`${gatewayBase()}/ipfs/${cid}`, {
    signal: AbortSignal.timeout(timeoutMs),
    redirect: "follow",
  });
  if (!response.ok || response.body === null) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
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

function imageResponse(bytes: Uint8Array, type: string): Response {
  return new Response(bytes, {
    headers: {
      "Content-Type": type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}

function notFound(): Response {
  return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
}
