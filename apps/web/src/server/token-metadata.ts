import { detectTokenLogoType, ipfsCid, maxTokenLogoBytes } from "../token-logo-state";

export interface PublicTokenMetadata {
  readonly description: string | null;
  readonly website: string | null;
  readonly x: string | null;
  readonly telegram: string | null;
  readonly imageCid: string | null;
}

const maxMetadataBytes = 64_000;
const timeoutMs = 25_000;
const maxCacheEntries = 300;
const metadataCache = new Map<string, PublicTokenMetadata>();
const imageCache = new Map<string, { readonly bytes: Uint8Array; readonly type: string }>();

/**
 * Reads a token's metadata JSON (pinned at launch) from IPFS and keeps only the public
 * fields the site shows, with links limited to HTTPS. Content-addressed, so cached.
 */
export async function readTokenMetadata(cid: string): Promise<PublicTokenMetadata | null> {
  const cached = metadataCache.get(cid);
  if (cached) return cached;
  const bytes = await readIpfs(cid, maxMetadataBytes);
  if (bytes === null) return null;
  const raw: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const links =
    typeof record.links === "object" && record.links !== null
      ? (record.links as Record<string, unknown>)
      : {};
  const metadata: PublicTokenMetadata = {
    description: text(record.description, 1_000),
    website: httpsLink(links.website ?? record.website, null),
    x: httpsLink(links.x ?? record.x, ["x.com", "www.x.com", "twitter.com", "www.twitter.com"]),
    telegram: httpsLink(links.telegram ?? record.telegram, ["t.me", "www.t.me"]),
    imageCid: ipfsCid(record.image),
  };
  remember(metadataCache, cid, metadata);
  return metadata;
}

/** Reads and validates the logo image a metadata CID points to. */
export async function readTokenImage(
  metadataCid: string,
): Promise<{ readonly bytes: Uint8Array; readonly type: string } | null> {
  const cached = imageCache.get(metadataCid);
  if (cached) return cached;
  const metadata = await readTokenMetadata(metadataCid);
  if (metadata?.imageCid == null) return null;
  const bytes = await readIpfs(metadata.imageCid, maxTokenLogoBytes);
  const type = bytes === null ? null : detectTokenLogoType(bytes);
  if (bytes === null || type === null) return null;
  const image = { bytes, type };
  remember(imageCache, metadataCid, image);
  return image;
}

function remember<T>(cache: Map<string, T>, key: string, value: T): void {
  if (cache.size >= maxCacheEntries) cache.delete(cache.keys().next().value as string);
  cache.set(key, value);
}

function text(value: unknown, maximum: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maximum) : null;
}

function httpsLink(value: unknown, hosts: readonly string[] | null): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (hosts !== null && !hosts.includes(url.hostname.toLowerCase())) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Gateways tried at the same time; the first good answer wins. A configured gateway
 * (IPFS_GATEWAY_URL, or the backend's PINATA_GATEWAY_URL) comes first. Public gateways
 * are often slow or rate limited, so relying on one of them leaves logos blank.
 */
function gateways(): readonly string[] {
  const configured = [process.env.IPFS_GATEWAY_URL, process.env.PINATA_GATEWAY_URL]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value))
    .map((value) => {
      try {
        const url = new URL(value.includes("://") ? value : `https://${value}`);
        return url.protocol === "https:" ? url.origin : null;
      } catch {
        return null;
      }
    })
    .filter((value): value is string => value !== null);
  return [
    ...new Set([
      ...configured,
      "https://gateway.pinata.cloud",
      "https://ipfs.io",
      "https://dweb.link",
    ]),
  ];
}

async function readIpfs(cid: string, maxBytes: number): Promise<Uint8Array | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await Promise.any(
      gateways().map(async (gateway) => {
        const bytes = await readFrom(`${gateway}/ipfs/${cid}`, maxBytes, controller.signal);
        if (bytes === null) throw new Error(`No content from ${gateway}`);
        return bytes;
      }),
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    controller.abort(); // stop the slower gateways
  }
}

async function readFrom(
  url: string,
  maxBytes: number,
  signal: AbortSignal,
): Promise<Uint8Array | null> {
  const response = await fetch(url, { signal });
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
