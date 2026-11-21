export interface LaunchDraft {
  readonly name: string;
  readonly symbol: string;
  readonly description: string;
}

export interface LaunchDraftErrors {
  readonly name?: string;
  readonly symbol?: string;
  readonly description?: string;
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

  if (draft.description.length > 1_000) {
    errors.description = "Keep the description within 1,000 characters.";
  }

  return errors;
}

export function hasLaunchDraftErrors(errors: LaunchDraftErrors): boolean {
  return Object.values(errors).some(Boolean);
}
