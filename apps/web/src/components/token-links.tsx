"use client";

import { useEffect, useState } from "react";

import { tokenMetadataSrc } from "../token-logo-state";
import { XIcon } from "./site-header";

export interface TokenMetadataView {
  readonly description: string | null;
  readonly website: string | null;
  readonly x: string | null;
  readonly telegram: string | null;
}

/** Loads a token's description and links from its launch metadata. */
export function useTokenMetadata(metadataUri: string | null | undefined): TokenMetadataView | null {
  const src = tokenMetadataSrc(metadataUri);
  const [metadata, setMetadata] = useState<TokenMetadataView | null>(null);
  useEffect(() => {
    setMetadata(null);
    if (src === null) return;
    const controller = new AbortController();
    void fetch(src, { signal: controller.signal })
      .then(async (response) =>
        response.ok ? ((await response.json()) as TokenMetadataView) : null,
      )
      .then((value) => setMetadata(value))
      .catch(() => undefined);
    return () => controller.abort();
  }, [src]);
  return metadata;
}

/** Round icon links to the token's website, X and Telegram, when the creator set them. */
export function TokenLinks({ metadata }: Readonly<{ metadata: TokenMetadataView | null }>) {
  if (metadata === null) return null;
  const links = [
    { href: metadata.website, label: "Website", icon: <GlobeIcon /> },
    { href: metadata.x, label: "X", icon: <XIcon /> },
    { href: metadata.telegram, label: "Telegram", icon: <TelegramIcon /> },
  ].filter((link): link is typeof link & { href: string } => Boolean(link.href));
  if (links.length === 0) return null;
  return (
    <nav className="token-links" aria-label="Token links">
      {links.map((link) => (
        <a
          key={link.label}
          href={link.href}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={link.label}
          title={link.href}
        >
          {link.icon}
        </a>
      ))}
    </nav>
  );
}

function GlobeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TelegramIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M21.4 4.3 2.9 11.4c-1.3.5-1.3 1.2-.2 1.5l4.7 1.5 1.8 5.6c.2.6.1.9.8.9.5 0 .7-.2 1-.5l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8l3.1-14.6c.3-1.3-.5-1.9-1.4-1.5ZM8.3 14.1l9.9-6.3c.5-.3.9-.1.5.2l-8.4 7.6-.3 3.6-1.7-5.1Z"
      />
    </svg>
  );
}
