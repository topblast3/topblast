import type { GraduationCandidate, OperationFailure } from "./types.js";

export interface RetryPolicy {
  readonly maxAttempts: number;
  readonly initialDelayMs: number;
  readonly maximumDelayMs: number;
}

export function nextRetryAt(
  candidate: GraduationCandidate,
  failure: OperationFailure,
  policy: RetryPolicy,
  now: Date,
): Date | null {
  validateRetryPolicy(policy);
  if (!failure.retryable || candidate.attemptCount + 1 >= policy.maxAttempts) return null;

  const exponent = Math.min(candidate.attemptCount, 30);
  const delay = Math.min(policy.initialDelayMs * 2 ** exponent, policy.maximumDelayMs);
  return new Date(now.getTime() + delay);
}

function validateRetryPolicy(policy: RetryPolicy): void {
  if (policy.maxAttempts < 1 || policy.maxAttempts > 20) {
    throw new Error("Retry attempts must be between 1 and 20");
  }
  if (policy.initialDelayMs < 100 || policy.maximumDelayMs < policy.initialDelayMs) {
    throw new Error("Retry delays are invalid");
  }
}
