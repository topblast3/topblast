import type {
  Address,
  GraduationChainClient,
  Hex,
  OperationFailure,
  OperationResult,
} from "./types.js";

export interface GraduationTransport {
  readState(curve: Address): Promise<0 | 1 | 2>;
  estimateGraduationGas(curve: Address): Promise<bigint>;
  writeGraduation(curve: Address, gasLimit: bigint): Promise<Hex>;
  waitForReceipt(transactionHash: Hex): Promise<{ readonly success: boolean }>;
}

export interface GraduationChainClientOptions {
  readonly gasBufferBps: number;
}

/** Viem-backed graduation client; implements the GraduationChainClient port from types.ts. */
export class EvmGraduationClient implements GraduationChainClient {
  readonly #transport: GraduationTransport;
  readonly #gasBufferBps: number;
  readonly #gasEstimates = new Map<Address, bigint>();

  constructor(transport: GraduationTransport, options: GraduationChainClientOptions) {
    validateGasBuffer(options.gasBufferBps);
    this.#transport = transport;
    this.#gasBufferBps = options.gasBufferBps;
  }

  async getGraduationState(curve: Address): Promise<OperationResult<0 | 1 | 2>> {
    return this.#run(() => this.#transport.readState(curve));
  }

  async simulateGraduation(curve: Address): Promise<OperationResult<void>> {
    const result = await this.#run(() => this.#transport.estimateGraduationGas(curve));
    if (!result.ok) return result;
    if (result.value <= 0n) return failed("invalid-result", "Gas estimate must be positive", false);

    this.#gasEstimates.set(curve, result.value);
    return { ok: true, value: undefined };
  }

  async submitGraduation(curve: Address): Promise<OperationResult<Hex>> {
    const estimate = this.#gasEstimates.get(curve);
    this.#gasEstimates.delete(curve);
    if (estimate === undefined) {
      return failed("invalid-result", "Graduation must be simulated before submission", false);
    }
    return this.#run(() =>
      this.#transport.writeGraduation(curve, applyGasBuffer(estimate, this.#gasBufferBps)),
    );
  }

  async waitForSuccess(transactionHash: Hex): Promise<OperationResult<void>> {
    const result = await this.#run(() => this.#transport.waitForReceipt(transactionHash));
    if (!result.ok) return result;
    if (!result.value.success) {
      return failed("transaction-reverted", "Graduation transaction reverted", false);
    }
    return { ok: true, value: undefined };
  }

  async #run<T>(operation: () => Promise<T>): Promise<OperationResult<T>> {
    try {
      return { ok: true, value: await operation() };
    } catch (error) {
      return { ok: false, failure: mapGraduationError(error) };
    }
  }
}

export function applyGasBuffer(estimate: bigint, bufferBps: number): bigint {
  validateGasBuffer(bufferBps);
  if (estimate <= 0n) throw new Error("Gas estimate must be positive");
  return (estimate * BigInt(10_000 + bufferBps) + 9_999n) / 10_000n;
}

export function mapGraduationError(error: unknown): OperationFailure {
  const message = readableError(error);
  const normalized = message.toLowerCase();

  // A keeper wallet that runs dry is topped up by operators; keep the token queued.
  if (normalized.includes("insufficient funds")) {
    return { code: "insufficient-balance", message, retryable: true };
  }
  if (normalized.includes("adapter") && normalized.includes("unavailable")) {
    return { code: "adapter-unavailable", message, retryable: false };
  }
  // graduate() is permissionless and idempotent, so an unexpected revert (stale RPC state,
  // a reorg, a racing graduation) is retried with backoff until KEEPER_MAX_ATTEMPTS
  // instead of leaving the token stuck on its curve after a single failure.
  if (normalized.includes("revert")) {
    return { code: "simulation-failed", message, retryable: true };
  }
  return { code: "rpc-unavailable", message, retryable: true };
}

function failed<T>(
  code: OperationFailure["code"],
  message: string,
  retryable: boolean,
): OperationResult<T> {
  return { ok: false, failure: { code, message, retryable } };
}

function readableError(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  return "Chain RPC request failed";
}

/** One log-safe line for a failure: no URLs (RPC keys live in them), bounded length. */
export function loggableFailureMessage(message: string): string {
  return message
    .replace(/[a-z]+:\/\/\S+/giu, "<url>")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 300);
}

function validateGasBuffer(bufferBps: number): void {
  if (!Number.isInteger(bufferBps) || bufferBps < 0 || bufferBps > 5_000) {
    throw new Error("Gas buffer must be an integer between 0 and 5,000 basis points");
  }
}
