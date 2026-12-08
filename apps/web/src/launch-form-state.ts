export interface LaunchDraft {
  readonly name: string;
  readonly symbol: string;
  readonly description: string;
  readonly image: File | null;
  readonly website: string;
  readonly xProfile: string;
  readonly telegram: string;
  readonly initialBuy?: string;
}

export interface LaunchDraftErrors {
  readonly name?: string;
  readonly symbol?: string;
  readonly description?: string;
  readonly image?: string;
  readonly website?: string;
  readonly xProfile?: string;
  readonly telegram?: string;
  readonly initialBuy?: string;
}

export function validateLaunchDraft(
  draft: LaunchDraft,
  maxInitialBuyWei?: bigint,
  nativeSymbol = "ETH",
  maxInitialBuyLabel?: string,
): LaunchDraftErrors {
  const errors: Partial<Record<keyof LaunchDraft, string>> = {};
  const name = draft.name.trim();

  if (name.length === 0 || name.length > 64) {
    errors.name = "Use a token name between 1 and 64 characters.";
  }

  if (!/^[A-Z0-9]{1,12}$/u.test(draft.symbol)) {
    errors.symbol = "Use 1 to 12 uppercase letters or numbers.";
  }

  if (draft.description.trim().length === 0 || draft.description.length > 1_000) {
    errors.description = "Use a description between 1 and 1,000 characters.";
  }

  if (!draft.image) errors.image = "Add a token logo.";
  else if (!acceptedImageTypes.has(draft.image.type))
    errors.image = "Use a PNG, JPEG, WebP, or GIF logo.";
  else if (draft.image.size > 2_000_000) errors.image = "Keep the token logo below 2 MB.";

  if (!validHttpsUrl(normalizeWebsiteInput(draft.website))) {
    errors.website = "Enter a complete HTTPS website URL or domain.";
  }
  if (!validXProfile(normalizeXProfileInput(draft.xProfile))) {
    errors.xProfile = "Enter an X username or complete x.com profile URL.";
  }
  if (draft.telegram.trim() && !validTelegram(draft.telegram)) {
    errors.telegram = "Use a t.me link or Telegram @username.";
  }
  if (draft.initialBuy?.trim()) {
    const parsed = parseInitialBuyWei(draft.initialBuy);
    if (parsed === null) {
      errors.initialBuy = "Enter a valid non-negative amount (up to 18 decimals).";
    } else if (maxInitialBuyWei !== undefined && parsed > maxInitialBuyWei) {
      errors.initialBuy = `Initial dev buy cannot exceed ${maxInitialBuyLabel ?? ""} ${nativeSymbol} (1% max per tx).`.replace(
        "  ",
        " ",
      );
    }
  }

  return errors;
}

/** Parses an optional decimal native amount into wei; empty returns 0n, invalid returns null. */
export function parseInitialBuyWei(value?: string): bigint | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return 0n;
  const match = /^(\d+)(?:\.(\d{1,18}))?$/u.exec(trimmed);
  if (!match) return null;
  const whole = BigInt(match[1] ?? "0") * 10n ** 18n;
  const fraction = BigInt((match[2] ?? "").padEnd(18, "0"));
  return whole + fraction;
}

/** Adds https:// to bare domains while keeping explicit schemes untouched. */
export function normalizeWebsiteInput(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(trimmed)) return trimmed;
  if (trimmed.includes(".") && !/\s/u.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

/** Expands a bare X handle or x.com/twitter.com path into https://x.com/... */
export function normalizeXProfileInput(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(trimmed)) {
    return trimmed.replace(/^https:\/\/(www\.)?twitter\.com\//iu, "https://x.com/");
  }
  if (/^(www\.)?(x|twitter)\.com\//iu.test(trimmed)) {
    return `https://${trimmed.replace(/^(www\.)?twitter\.com\//iu, "x.com/")}`;
  }
  const handle = trimmed.replace(/^@+/u, "");
  if (/^[A-Za-z0-9_]{1,15}$/u.test(handle)) return `https://x.com/${handle}`;
  return trimmed;
}

/** Expands a Telegram username or t.me path into https://t.me/... */
export function normalizeTelegramInput(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(trimmed)) return trimmed;
  if (/^(www\.)?t\.me\//iu.test(trimmed)) return `https://${trimmed}`;
  const handle = trimmed.replace(/^@+/u, "");
  if (/^[A-Za-z0-9_]{5,32}$/u.test(handle)) return `https://t.me/${handle}`;
  return trimmed;
}

/** Normalizes Website, X, and Telegram fields for launch validation and metadata. */
export function normalizeLaunchDraft(draft: LaunchDraft): LaunchDraft {
  return {
    ...draft,
    website: normalizeWebsiteInput(draft.website),
    xProfile: normalizeXProfileInput(draft.xProfile),
    telegram: normalizeTelegramInput(draft.telegram),
  };
}

const acceptedImageTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

function validHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function validXProfile(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      ["x.com", "www.x.com"].includes(url.hostname) &&
      url.pathname.length > 1
    );
  } catch {
    return false;
  }
}

function validTelegram(value: string): boolean {
  if (/^@[A-Za-z0-9_]{5,32}$/u.test(value.trim())) return true;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      ["t.me", "www.t.me"].includes(url.hostname) &&
      url.pathname.length > 1
    );
  } catch {
    return false;
  }
}

export function hasLaunchDraftErrors(errors: LaunchDraftErrors): boolean {
  return Object.values(errors).some(Boolean);
}
