export const maxTokenLogoBytes = 2_000_000;

export type TokenLogoType = "image/png" | "image/jpeg" | "image/webp" | "image/gif";

const extensions: Readonly<Record<TokenLogoType, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** Accepts only complete HTTPS links on the default port, without credentials. */
export function parseTokenLogoUrl(value: string): URL | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (url.port && url.port !== "443") return null;
    return url;
  } catch {
    return null;
  }
}

/** Identifies the image type from its first bytes, so a renamed file cannot pass as an image. */
export function detectTokenLogoType(bytes: Uint8Array): TokenLogoType | null {
  const startsWith = (...signature: number[]) =>
    signature.every((byte, index) => bytes[index] === byte);
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (startsWith(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (startsWith(0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (
    startsWith(0x52, 0x49, 0x46, 0x46) &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

/** Builds a readable file name from the link, with the extension of the detected type. */
export function tokenLogoFileName(url: URL, type: TokenLogoType): string {
  const last = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "");
  const base = last.replace(/\.[A-Za-z0-9]+$/u, "").replace(/[^A-Za-z0-9_-]+/gu, "-");
  return `${base.slice(0, 48) || "token-logo"}.${extensions[type]}`;
}

export function formatTokenLogoSize(bytes: number): string {
  if (bytes < 1_000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 100) / 10} KB`;
  return `${Math.round(bytes / 100_000) / 10} MB`;
}

/**
 * True for addresses a server must never fetch on a visitor's behalf: loopback,
 * private, link-local, carrier-grade NAT, multicast, reserved and unspecified ranges.
 */
export function isBlockedAddress(address: string): boolean {
  const ip = address.toLowerCase().replace(/^\[|\]$/gu, "");
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/u.exec(ip);
  if (mapped?.[1]) return isBlockedAddress(mapped[1]);

  const v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/u.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }

  if (ip === "::" || ip === "::1") return true;
  const first = Number.parseInt(ip.split(":")[0] || "0", 16);
  return (
    (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (first & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (first & 0xff00) === 0xff00 || // ff00::/8 multicast
    ip.startsWith("64:ff9b:") || // NAT64 can reach IPv4 ranges
    ip.startsWith("2001:db8:")
  );
}

/** Returns the CID of an `ipfs://<cid>` URI, or null for anything else. */
export function ipfsCid(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^ipfs:\/\/(?:ipfs\/)?([A-Za-z0-9]{46,100})$/u.exec(value.trim());
  return match?.[1] ?? null;
}

/** Browser URL of a token's logo, served from its onchain metadata by this site. */
export function tokenLogoSrc(metadataUri: string | null | undefined): string | null {
  const cid = ipfsCid(metadataUri);
  return cid === null ? null : `/api/token-image/${cid}`;
}

/** Browser URL of a token's public metadata (description and links). */
export function tokenMetadataSrc(metadataUri: string | null | undefined): string | null {
  const cid = ipfsCid(metadataUri);
  return cid === null ? null : `/api/token-metadata/${cid}`;
}
