import { loggableFailureMessage } from "./graduation-chain-client.js";
import { nextRetryAt, type RetryPolicy } from "./retry.js";
import type {
  GraduationCandidate,
  GraduationChainClient,
  GraduationRepository,
  KeeperReporter,
  OperationFailure,
} from "./types.js";

export interface GraduationLoopOptions {
  readonly batchSize: number;
  readonly retryPolicy: RetryPolicy;
  readonly now: () => Date;
}

export class GraduationLoop {
  readonly #repository: GraduationRepository;
  readonly #chain: GraduationChainClient;
  readonly #reporter: KeeperReporter;
  readonly #options: GraduationLoopOptions;

  constructor(
    repository: GraduationRepository,
    chain: GraduationChainClient,
    reporter: KeeperReporter,
    options: GraduationLoopOptions,
  ) {
    if (options.batchSize < 1 || options.batchSize > 100) {
      throw new Error("Graduation batch size must be between 1 and 100");
    }
    this.#repository = repository;
    this.#chain = chain;
    this.#reporter = reporter;
    this.#options = options;
  }

  async runOnce(): Promise<number> {
    const candidates = await this.#repository.recoverCandidates(this.#options.batchSize);
    if (candidates.length === 0) {
      this.#reporter.emit(idleEvent());
      return 0;
    }

    for (const candidate of candidates) await this.#process(candidate);
    return candidates.length;
  }

  async #process(candidate: GraduationCandidate): Promise<void> {
    this.#reporter.emit(candidateEvent(candidate, "started"));
    const state = await this.#chain.getGraduationState(candidate.curve);
    if (!state.ok) return this.#handleFailure(candidate, state.failure);
    if (state.value === 2) {
      await this.#repository.markCompleted(candidate, null);
      this.#reporter.emit(candidateEvent(candidate, "completed"));
      return;
    }
    if (state.value === 1) {
      return this.#handleFailure(candidate, inProgressFailure());
    }

    const simulation = await this.#chain.simulateGraduation(candidate.curve);
    if (!simulation.ok) return this.#handleFailure(candidate, simulation.failure);

    await this.#repository.markInProgress(candidate);
    const submission = await this.#chain.submitGraduation(candidate.curve);
    if (!submission.ok) return this.#handleFailure(candidate, submission.failure);
    await this.#repository.markSubmitted(candidate, submission.value);
    this.#reporter.emit(candidateEvent(candidate, "submitted"));

    const receipt = await this.#chain.waitForSuccess(submission.value);
    if (!receipt.ok) return this.#handleFailure(candidate, receipt.failure);
    await this.#repository.markCompleted(candidate, submission.value);
    this.#reporter.emit(candidateEvent(candidate, "completed"));
  }

  async #handleFailure(candidate: GraduationCandidate, failure: OperationFailure): Promise<void> {
    const retryAt = nextRetryAt(candidate, failure, this.#options.retryPolicy, this.#options.now());
    if (!retryAt) {
      await this.#repository.markTerminalFailure(candidate, failure);
      this.#reporter.emit(candidateEvent(candidate, "failed", failure));
      return;
    }

    await this.#repository.scheduleRetry(candidate, failure, retryAt);
    this.#reporter.emit(candidateEvent(candidate, "retry", failure));
  }
}

function idleEvent() {
  return { loop: "graduation", status: "idle", chainId: null, subject: null } as const;
}

function candidateEvent(
  candidate: GraduationCandidate,
  status: "started" | "submitted" | "completed" | "retry" | "failed",
  failure?: OperationFailure,
) {
  return {
    loop: "graduation",
    status,
    chainId: candidate.chainId,
    subject: candidate.token,
    ...(failure
      ? { failureCode: failure.code, failureMessage: loggableFailureMessage(failure.message) }
      : {}),
  } as const;
}

function inProgressFailure(): OperationFailure {
  return {
    code: "already-in-progress",
    message: "Graduation is already in progress and will be checked again",
    retryable: true,
  };
}
