import { loggableFailureMessage } from "./graduation-chain-client.js";
import type {
  BuybackChainClient,
  BuybackPlan,
  BuybackSource,
  KeeperReporter,
  OperationFailure,
} from "./types.js";

export class BuybackLoop {
  readonly #source: BuybackSource;
  readonly #chain: BuybackChainClient;
  readonly #reporter: KeeperReporter;

  constructor(source: BuybackSource, chain: BuybackChainClient, reporter: KeeperReporter) {
    this.#source = source;
    this.#chain = chain;
    this.#reporter = reporter;
  }

  async runOnce(): Promise<boolean> {
    const plan = await this.#source.nextPlan();
    if (!plan) {
      this.#reporter.emit({ loop: "buyback", status: "idle", chainId: null, subject: null });
      return false;
    }

    this.#reporter.emit(planEvent(plan, "started"));
    const simulation = await this.#chain.simulateBuyback(plan);
    if (!simulation.ok) return this.#fail(plan, simulation.failure);

    const submission = await this.#chain.submitBuyback(plan);
    if (!submission.ok) return this.#fail(plan, submission.failure);
    await this.#source.markSubmitted(plan, submission.value);
    this.#reporter.emit(planEvent(plan, "submitted"));

    const receipt = await this.#chain.waitForSuccess(submission.value);
    if (!receipt.ok) return this.#fail(plan, receipt.failure);
    await this.#source.markCompleted(plan, submission.value);
    this.#reporter.emit(planEvent(plan, "completed"));
    return true;
  }

  async #fail(plan: BuybackPlan, failure: OperationFailure): Promise<false> {
    await this.#source.markFailed(plan, failure);
    this.#reporter.emit(planEvent(plan, "failed", failure));
    return false;
  }
}

function planEvent(
  plan: BuybackPlan,
  status: "started" | "submitted" | "completed" | "failed",
  failure?: OperationFailure,
) {
  return {
    loop: "buyback",
    status,
    chainId: plan.chainId,
    subject: plan.amount.toString(),
    ...(failure
      ? { failureCode: failure.code, failureMessage: loggableFailureMessage(failure.message) }
      : {}),
  } as const;
}
