export type ApiErrorCode =
  | "invalid-request"
  | "not-found"
  | "simulation-failed"
  | "route-unavailable"
  | "service-unavailable";

export interface ApiError {
  readonly code: ApiErrorCode;
  readonly message: string;
  readonly retryable: boolean;
  readonly details: readonly string[];
}

export type ApiResult<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly error: ApiError };

export function failure(
  code: ApiErrorCode,
  message: string,
  options: { readonly retryable?: boolean; readonly details?: readonly string[] } = {},
): ApiResult<never> {
  return {
    ok: false,
    error: {
      code,
      message,
      retryable: options.retryable ?? false,
      details: options.details ?? [],
    },
  };
}
