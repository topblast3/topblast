"use client";

import { useState } from "react";

import { tokenLogoSrc } from "../token-logo-state";

/** Token logo from its onchain metadata, falling back to the ticker initials. */
export function TokenLogo({
  metadataUri,
  symbol,
  large = false,
}: Readonly<{ metadataUri?: string | null | undefined; symbol: string; large?: boolean }>) {
  const src = tokenLogoSrc(metadataUri);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = src !== null && failedSrc !== src;

  return (
    <span
      className={`token-avatar${large ? " token-avatar-large" : ""}${showImage ? " token-avatar-image" : ""}`}
      aria-hidden="true"
    >
      {showImage ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailedSrc(src)} />
      ) : (
        symbol.slice(0, 2)
      )}
    </span>
  );
}
