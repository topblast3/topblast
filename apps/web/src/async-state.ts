export type AsyncState<T> =
  | { readonly status: "idle" }
  | { readonly status: "loading" }
  | { readonly status: "success"; readonly data: T }
  | {
      readonly status: "error";
      readonly message: string;
      readonly retryable: boolean;
      readonly requestId: string | null;
    };

export function loading<T>(): AsyncState<T> {
  return { status: "loading" };
}

export function failed<T>(
  message: string,
  options: { readonly retryable?: boolean; readonly requestId?: string | null } = {},
): AsyncState<T> {
  return {
    status: "error",
    message: readableMessage(message),
    retryable: options.retryable ?? true,
    requestId: options.requestId ?? null,
  };
}

function readableMessage(message: string): string {
  const value = message.trim();
  return value.length > 0 ? value : "Something went wrong. Please try again";
}
