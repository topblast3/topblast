"use client";

import { useEffect, useId, useState } from "react";

import {
  formatTokenLogoSize,
  parseTokenLogoUrl,
  type TokenLogoType,
  tokenLogoFileName,
} from "../token-logo-state";

type LogoSource = "file" | "link";

type LinkState =
  | { readonly kind: "idle" }
  | { readonly kind: "loading" }
  | { readonly kind: "error"; readonly message: string };

interface TokenLogoFieldProps {
  readonly image: File | null;
  readonly error?: string | undefined;
  readonly walletConnected: boolean;
  readonly walletBusy: boolean;
  readonly onConnectWallet: () => void;
  readonly onChange: (file: File | null) => void;
  readonly onTouched: () => void;
}

const accept = "image/png,image/jpeg,image/webp,image/gif";

export function TokenLogoField({
  image,
  error,
  walletConnected,
  walletBusy,
  onConnectWallet,
  onChange,
  onTouched,
}: TokenLogoFieldProps) {
  const inputId = useId();
  const [source, setSource] = useState<LogoSource>("file");
  const [link, setLink] = useState("");
  const [linkState, setLinkState] = useState<LinkState>({ kind: "idle" });
  const [dragging, setDragging] = useState(false);
  const preview = usePreviewUrl(image);

  function pickFile(file: File | null | undefined) {
    if (!file) return;
    onChange(file);
    onTouched();
  }

  async function loadFromLink() {
    const url = parseTokenLogoUrl(link);
    if (url === null) {
      setLinkState({ kind: "error", message: "Use a complete HTTPS image link." });
      return;
    }
    setLinkState({ kind: "loading" });
    try {
      const response = await fetch("/api/token-logo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ url: url.toString() }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(payload?.error?.message ?? "The image could not be loaded.");
      }
      const blob = await response.blob();
      const type = blob.type as TokenLogoType;
      const finalUrl = parseTokenLogoUrl(response.headers.get("x-token-logo-url") ?? "") ?? url;
      onChange(new File([blob], tokenLogoFileName(finalUrl, type), { type }));
      onTouched();
      setLinkState({ kind: "idle" });
    } catch (loadError) {
      setLinkState({
        kind: "error",
        message:
          loadError instanceof Error && loadError.message
            ? loadError.message
            : "The image could not be loaded.",
      });
    }
  }

  const message =
    error ?? (source === "link" && linkState.kind === "error" ? linkState.message : undefined);

  if (!walletConnected) {
    return (
      <div className="form-field logo-field">
        <span>Token logo</span>
        <div className="logo-locked">
          <p>Connect your wallet to add the token logo.</p>
          <button
            className="button button-secondary"
            type="button"
            onClick={onConnectWallet}
            disabled={walletBusy}
          >
            {walletBusy ? "Checking wallet…" : "Connect wallet"}
          </button>
        </div>
        <small className={error ? "field-error" : undefined} aria-live="polite">
          {error ?? "Required · PNG, JPEG, WebP, or GIF · max 2 MB"}
        </small>
      </div>
    );
  }

  return (
    <div className="form-field logo-field">
      <div className="logo-field-head">
        <span>Token logo</span>
        <div className="logo-source" role="tablist" aria-label="Logo source">
          <button
            type="button"
            role="tab"
            aria-selected={source === "file"}
            onClick={() => setSource("file")}
          >
            Upload file
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={source === "link"}
            onClick={() => setSource("link")}
          >
            From link
          </button>
        </div>
      </div>

      {image && preview ? (
        <div className="logo-preview">
          <img src={preview} alt="Token logo preview" width="72" height="72" />
          <div>
            <strong>{image.name}</strong>
            <small>
              {formatTokenLogoSize(image.size)} · {image.type.replace("image/", "").toUpperCase()}
            </small>
          </div>
          <button
            className="button button-secondary"
            type="button"
            onClick={() => {
              onChange(null);
              onTouched();
            }}
          >
            Remove
          </button>
        </div>
      ) : null}

      {source === "file" ? (
        <label
          className={`logo-drop${dragging ? " logo-drop-active" : ""}`}
          htmlFor={inputId}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            pickFile(event.dataTransfer.files[0]);
          }}
        >
          <input
            id={inputId}
            className="sr-only"
            type="file"
            accept={accept}
            onChange={(event) => {
              pickFile(event.target.files?.[0]);
              event.target.value = "";
            }}
            onBlur={onTouched}
            aria-invalid={Boolean(error)}
          />
          <strong>{image ? "Replace image" : "Choose an image"}</strong>
          <small>or drop it here</small>
        </label>
      ) : (
        <div className="logo-link">
          <input
            type="url"
            inputMode="url"
            placeholder="https://"
            value={link}
            onChange={(event) => {
              setLink(event.target.value);
              if (linkState.kind === "error") setLinkState({ kind: "idle" });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void loadFromLink();
              }
            }}
            aria-label="Token logo link"
            aria-invalid={linkState.kind === "error"}
            spellCheck={false}
          />
          <button
            className="button"
            type="button"
            onClick={() => void loadFromLink()}
            disabled={linkState.kind === "loading" || link.trim() === ""}
          >
            {linkState.kind === "loading" ? "Loading…" : "Load"}
          </button>
        </div>
      )}

      <small className={message ? "field-error" : undefined} aria-live="polite">
        {message ?? "Required · PNG, JPEG, WebP, or GIF · max 2 MB"}
      </small>
    </div>
  );
}

function usePreviewUrl(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return url;
}
