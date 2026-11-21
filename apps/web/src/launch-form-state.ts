export interface LaunchDraft {
  readonly name: string;
  readonly symbol: string;
  readonly description: string;
  readonly image: File | null;
  readonly website: string;
  readonly xProfile: string;
  readonly telegram: string;
}

export interface LaunchDraftErrors {
  readonly name?: string;
  readonly symbol?: string;
  readonly description?: string;
  readonly image?: string;
  readonly website?: string;
  readonly xProfile?: string;
  readonly telegram?: string;
}

export function validateLaunchDraft(draft: LaunchDraft): LaunchDraftErrors {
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

  if (!validHttpsUrl(draft.website)) errors.website = "Enter a complete HTTPS website URL.";
  if (!validXProfile(draft.xProfile)) errors.xProfile = "Enter a complete x.com profile URL.";
  if (draft.telegram.trim() && !validTelegram(draft.telegram)) {
    errors.telegram = "Use a t.me link or Telegram @username.";
  }

  return errors;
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
