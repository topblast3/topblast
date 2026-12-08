"use client";

import { useState } from "react";

import { tokenLogoSrc } from "../token-logo-state";
import { TokenChainBadges } from "./chain-badge";

/**
 * Token logo from its onchain metadata. The ticker initials are always drawn first,
 * so a token without a logo, a logo still loading, or a logo that fails to load
 * all show the initials. The image only covers them once it has actually loaded.
 */
export function TokenLogo({
  metadataUri,
  symbol,
  large = false,
  chainId,
  multichain = false,
}: Readonly<{
  metadataUri?: string | null | undefined;
  symbol: string;
  large?: boolean;
  chainId?: number;
  multichain?: boolean;
}>) {
  const src = tokenLogoSrc(metadataUri);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const tryImage = src !== null && failedSrc !== src;
  const loaded = tryImage && loadedSrc === src;

  const avatar = (
    <span
      className={`token-avatar${large ? " token-avatar-large" : ""}${loaded ? " token-avatar-image" : ""}`}
      aria-hidden="true"
    >
      <span className="token-avatar-initials">{initials(symbol)}</span>
      {tryImage ? (
        <img
          key={src}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          className={loaded ? "token-avatar-loaded" : undefined}
          onLoad={(event) => {
            // A zero-size image (broken or empty file) counts as a failure.
            if (event.currentTarget.naturalWidth > 0) setLoadedSrc(src);
            else setFailedSrc(src);
          }}
          onError={() => setFailedSrc(src)}
        />
      ) : null}
    </span>
  );

  if (chainId === undefined) return avatar;
  return (
    <span className="token-avatar-wrap">
      {avatar}
      <TokenChainBadges chainId={chainId} multichain={multichain} />
    </span>
  );
}

/** Up to two letters or digits from the ticker, uppercased; "?" when there are none. */
function initials(symbol: string): string {
  const letters = symbol.replace(/[^\p{L}\p{N}]/gu, "");
  return (letters.slice(0, 2) || "?").toUpperCase();
}
