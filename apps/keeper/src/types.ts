export type Address = `0x${string}`;
export type Hex = `0x${string}`;

export interface GraduationCandidate {
  readonly chainId: 4_663 | 46_630 | 99_901 | 99_801;
  readonly token: Address;
  readonly curve: Address;
  readonly attemptCount: number;
}

export type GraduationFailureCode =
  | "adapter-unavailable"
  | "already-in-progress"
  | "insufficient-balance"
  | "invalid-result"
  | "simulation-failed"
  | "transaction-reverted"
  | "rpc-unavailable";

export interface OperationFailure {
  readonly code: GraduationFailureCode;
  readonly message: string;
  readonly retryable: boolean;
}

export type OperationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly failure: OperationFailure };

export interface GraduationRepository {
  recoverCandidates(limit: number): Promise<readonly GraduationCandidate[]>;
  markInProgress(candidate: GraduationCandidate): Promise<void>;
  markSubmitted(candidate: GraduationCandidate, transactionHash: Hex): Promise<void>;
  markCompleted(candidate: GraduationCandidate, transactionHash: Hex | null): Promise<void>;
  scheduleRetry(
    candidate: GraduationCandidate,
    failure: OperationFailure,
    nextAttemptAt: Date,
  ): Promise<void>;
  markTerminalFailure(candidate: GraduationCandidate, failure: OperationFailure): Promise<void>;
}

export interface GraduationChainClient {
  getGraduationState(curve: Address): Promise<OperationResult<0 | 1 | 2>>;
  simulateGraduation(curve: Address): Promise<OperationResult<void>>;
  submitGraduation(curve: Address): Promise<OperationResult<Hex>>;
  waitForSuccess(transactionHash: Hex): Promise<OperationResult<void>>;
}

export interface BuybackPlan {
  readonly chainId: 4_663 | 46_630 | 99_901 | 99_801;
  readonly amount: bigint;
  readonly minimumTokensOut: bigint;
  readonly deadline: Date;
}

export interface BuybackSource {
  nextPlan(): Promise<BuybackPlan | null>;
  markSubmitted(plan: BuybackPlan, transactionHash: Hex): Promise<void>;
  markCompleted(plan: BuybackPlan, transactionHash: Hex): Promise<void>;
  markFailed(plan: BuybackPlan, failure: OperationFailure): Promise<void>;
}

export interface BuybackChainClient {
  simulateBuyback(plan: BuybackPlan): Promise<OperationResult<void>>;
  submitBuyback(plan: BuybackPlan): Promise<OperationResult<Hex>>;
  waitForSuccess(transactionHash: Hex): Promise<OperationResult<void>>;
}

export interface KeeperEvent {
  readonly loop: "graduation" | "buyback";
  readonly status: "idle" | "started" | "submitted" | "completed" | "retry" | "failed";
  readonly chainId: number | null;
  readonly subject: string | null;
  readonly failureCode?: GraduationFailureCode;
  readonly failureMessage?: string;
}

export interface KeeperReporter {
  emit(event: KeeperEvent): void;
}
