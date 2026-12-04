import assert from "node:assert/strict";
import test from "node:test";

import {
  BuybackLoop,
  GraduationLoop,
  AlertingKeeperReporter,
  OperatorBalanceMonitor,
  PostgresGraduationRepository,
  GraduationChainClient,
  applyGasBuffer,
  nextRetryAt,
  type BuybackChainClient,
  type BuybackPlan,
  type BuybackSource,
  type Address,
  type GraduationCandidate,
  type GraduationChainClient,
  type GraduationTransport,
  type GraduationRepository,
  type KeeperEvent,
  type KeeperAlert,
  type KeeperReporter,
  type OperationFailure,
  type OperationResult,
  type SqlClient,
} from "../src/index.js";
import { loggableFailureMessage, mapGraduationError } from "../src/graduation-chain-client.js";

const TOKEN = `0x${"1".repeat(40)}` as const;
const CURVE = `0x${"2".repeat(40)}` as const;
const TRANSACTION = `0x${"a".repeat(64)}` as const;
const candidate: GraduationCandidate = {
  chainId: 46_630,
  token: TOKEN,
  curve: CURVE,
  attemptCount: 0,
};

test("graduation loop simulates, submits, and confirms sequentially", async () => {
  const repository = new GraduationMemoryRepository([candidate]);
  const reporter = new MemoryReporter();
  const loop = createGraduationLoop(repository, new SuccessfulGraduationClient(), reporter);

  assert.equal(await loop.runOnce(), 1);
  assert.deepEqual(repository.transitions, ["in-progress", "submitted", "completed"]);
  assert.deepEqual(
    reporter.events.map((event) => event.status),
    ["started", "submitted", "completed"],
  );
});

test("completed graduation recovery is idempotent", async () => {
  const repository = new GraduationMemoryRepository([candidate]);
  const client = new SuccessfulGraduationClient();
  client.state = 2;
  const loop = createGraduationLoop(repository, client, new MemoryReporter());

  await loop.runOnce();
  assert.deepEqual(repository.transitions, ["completed"]);
  assert.equal(client.submissions, 0);
});

test("retry policy stops terminal and exhausted failures", () => {
  const retryable = failure("rpc-unavailable", true);
  const now = new Date("2026-11-21T00:00:00.000Z");
  const policy = { maxAttempts: 3, initialDelayMs: 1_000, maximumDelayMs: 8_000 };

  assert.equal(nextRetryAt(candidate, retryable, policy, now)?.getTime(), now.getTime() + 1_000);
  assert.equal(nextRetryAt({ ...candidate, attemptCount: 2 }, retryable, policy, now), null);
  assert.equal(nextRetryAt(candidate, failure("invalid-result", false), policy, now), null);
});

test("buyback failure remains isolated and produces a typed event", async () => {
  const source = new BuybackMemorySource();
  const reporter = new MemoryReporter();
  const chain: BuybackChainClient = {
    simulateBuyback: async () => ({
      ok: false,
      failure: failure("simulation-failed", false),
    }),
    submitBuyback: async () => success(TRANSACTION),
    waitForSuccess: async () => success(undefined),
  };
  const loop = new BuybackLoop(source, chain, reporter);

  assert.equal(await loop.runOnce(), false);
  assert.equal(source.failed, true);
  assert.equal(reporter.events.at(-1)?.failureCode, "simulation-failed");
});

test("Robinhood graduation client requires simulation and applies a bounded gas buffer", async () => {
  const transport = new MemoryGraduationTransport();
  const client = new GraduationChainClient(transport, { gasBufferBps: 2_000 });

  assert.equal((await client.submitGraduation(CURVE)).ok, false);
  assert.deepEqual(await client.simulateGraduation(CURVE), { ok: true, value: undefined });
  assert.deepEqual(await client.submitGraduation(CURVE), { ok: true, value: TRANSACTION });
  assert.equal(transport.submittedGas, 120_000n);
  assert.equal(applyGasBuffer(100_001n, 1_000), 110_002n);
});

test("Robinhood graduation client maps RPC and balance failures", async () => {
  const rpcTransport = new MemoryGraduationTransport();
  rpcTransport.readFailure = new Error("request timed out");
  const rpcClient = new GraduationChainClient(rpcTransport, { gasBufferBps: 2_000 });
  const rpcResult = await rpcClient.getGraduationState(CURVE);
  assert.equal(rpcResult.ok ? null : rpcResult.failure.code, "rpc-unavailable");

  const balanceTransport = new MemoryGraduationTransport();
  balanceTransport.writeFailure = new Error("insufficient funds for gas");
  const balanceClient = new GraduationChainClient(balanceTransport, { gasBufferBps: 2_000 });
  await balanceClient.simulateGraduation(CURVE);
  const balanceResult = await balanceClient.submitGraduation(CURVE);
  assert.equal(balanceResult.ok ? null : balanceResult.failure.code, "insufficient-balance");
});

test("keeper reporter emits a dedicated adapter alert for terminal failure", () => {
  const reporter = new MemoryReporter();
  const alerts = new MemoryAlerts();
  const alertingReporter = new AlertingKeeperReporter(reporter, alerts);

  alertingReporter.emit({
    loop: "graduation",
    status: "failed",
    chainId: 46_630,
    subject: TOKEN,
    failureCode: "adapter-unavailable",
  });

  assert.equal(reporter.events.length, 1);
  assert.equal(alerts.values[0]?.code, "graduation-adapter-unavailable");
  assert.equal(alerts.values[0]?.severity, "critical");
});

test("balance monitor suppresses duplicate alerts until balance recovers", async () => {
  const alerts = new MemoryAlerts();
  let balance = 1n;
  const monitor = new OperatorBalanceMonitor(
    { getOperatorBalance: async () => balance },
    alerts,
    10n,
  );

  await monitor.check(46_630);
  await monitor.check(46_630);
  balance = 10n;
  await monitor.check(46_630);
  balance = 1n;
  await monitor.check(46_630);

  assert.equal(alerts.values.length, 2);
  assert.equal(alerts.values[0]?.code, "operator-balance-low");
});

test("graduation repository claims a bounded worker lease and maps candidates", async () => {
  const database = new MemorySqlClient();
  database.rows = [
    {
      chain_id: 46_630,
      token_address: TOKEN,
      curve_address: CURVE,
      attempt_count: 2,
    },
  ];
  const repository = createPostgresRepository(database);

  assert.deepEqual(await repository.recoverCandidates(10), [{ ...candidate, attemptCount: 2 }]);
  assert.match(database.queries[0]?.statement ?? "", /claim_topblast_graduation_candidates/u);
  assert.deepEqual(database.queries[0]?.parameters.slice(0, 3), [
    46_630,
    "123e4567-e89b-42d3-a456-426614174000",
    10,
  ]);
});

test("graduation repository refuses updates without its active lease", async () => {
  const database = new MemorySqlClient();
  database.affected = 0;
  const repository = createPostgresRepository(database);

  await assert.rejects(repository.markInProgress(candidate), /lease is missing or expired/u);
  await assert.rejects(
    repository.markInProgress({ ...candidate, chainId: 4_663 }),
    /different network/u,
  );
});

class GraduationMemoryRepository implements GraduationRepository {
  readonly transitions: string[] = [];

  constructor(private readonly candidates: readonly GraduationCandidate[]) {}

  async recoverCandidates(): Promise<readonly GraduationCandidate[]> {
    return this.candidates;
  }
  async markInProgress(): Promise<void> {
    this.transitions.push("in-progress");
  }
  async markSubmitted(): Promise<void> {
    this.transitions.push("submitted");
  }
  async markCompleted(): Promise<void> {
    this.transitions.push("completed");
  }
  async scheduleRetry(): Promise<void> {
    this.transitions.push("retry");
  }
  async markTerminalFailure(): Promise<void> {
    this.transitions.push("failed");
  }
}

class SuccessfulGraduationClient implements GraduationChainClient {
  state: 0 | 1 | 2 = 0;
  submissions = 0;

  async getGraduationState(): Promise<OperationResult<0 | 1 | 2>> {
    return success(this.state);
  }
  async simulateGraduation(): Promise<OperationResult<void>> {
    return success(undefined);
  }
  async submitGraduation(): Promise<OperationResult<typeof TRANSACTION>> {
    this.submissions += 1;
    return success(TRANSACTION);
  }
  async waitForSuccess(): Promise<OperationResult<void>> {
    return success(undefined);
  }
}

class MemoryGraduationTransport implements GraduationTransport {
  readFailure: Error | null = null;
  writeFailure: Error | null = null;
  submittedGas: bigint | null = null;

  async readState(): Promise<0 | 1 | 2> {
    if (this.readFailure) throw this.readFailure;
    return 0;
  }
  async estimateGraduationGas(): Promise<bigint> {
    return 100_000n;
  }
  async writeGraduation(_curve: Address, gasLimit: bigint): Promise<typeof TRANSACTION> {
    if (this.writeFailure) throw this.writeFailure;
    this.submittedGas = gasLimit;
    return TRANSACTION;
  }
  async waitForReceipt(): Promise<{ readonly success: boolean }> {
    return { success: true };
  }
}

class BuybackMemorySource implements BuybackSource {
  failed = false;
  readonly plan: BuybackPlan = {
    chainId: 46_630,
    amount: 1n,
    minimumTokensOut: 1n,
    deadline: new Date("2026-11-21T00:01:00.000Z"),
  };

  async nextPlan(): Promise<BuybackPlan> {
    return this.plan;
  }
  async markSubmitted(): Promise<void> {}
  async markCompleted(): Promise<void> {}
  async markFailed(): Promise<void> {
    this.failed = true;
  }
}

class MemoryReporter implements KeeperReporter {
  readonly events: KeeperEvent[] = [];

  emit(event: KeeperEvent): void {
    this.events.push(event);
  }
}

class MemoryAlerts {
  readonly values: KeeperAlert[] = [];

  emit(alert: KeeperAlert): void {
    this.values.push(alert);
  }
}

class MemorySqlClient implements SqlClient {
  rows: readonly unknown[] = [];
  affected = 1;
  readonly queries: Array<{
    readonly statement: string;
    readonly parameters: readonly unknown[];
  }> = [];

  async query<Row>(statement: string, parameters: readonly unknown[]): Promise<readonly Row[]> {
    this.queries.push({ statement, parameters });
    return this.rows as readonly Row[];
  }

  async execute(statement: string, parameters: readonly unknown[]): Promise<number> {
    this.queries.push({ statement, parameters });
    return this.affected;
  }
}

function createGraduationLoop(
  repository: GraduationRepository,
  chain: GraduationChainClient,
  reporter: KeeperReporter,
): GraduationLoop {
  return new GraduationLoop(repository, chain, reporter, {
    batchSize: 10,
    retryPolicy: { maxAttempts: 3, initialDelayMs: 1_000, maximumDelayMs: 8_000 },
    now: () => new Date("2026-11-21T00:00:00.000Z"),
  });
}

function createPostgresRepository(database: SqlClient): PostgresGraduationRepository {
  return new PostgresGraduationRepository(database, {
    chainId: 46_630,
    workerId: "123e4567-e89b-42d3-a456-426614174000",
    now: () => new Date("2026-11-21T00:00:00.000Z"),
  });
}

function success<T>(value: T): OperationResult<T> {
  return { ok: true, value };
}

function failure(code: OperationFailure["code"], retryable: boolean): OperationFailure {
  return { code, retryable, message: code };
}

test("unexpected graduation reverts and an empty keeper wallet stay retryable", () => {
  const revert = mapGraduationError(new Error("execution reverted: PoolNotInitialized()"));
  assert.equal(revert.code, "simulation-failed");
  assert.equal(revert.retryable, true);

  const broke = mapGraduationError(new Error("insufficient funds for gas * price + value"));
  assert.equal(broke.code, "insufficient-balance");
  assert.equal(broke.retryable, true);

  const adapter = mapGraduationError(new Error("Graduation adapter unavailable"));
  assert.equal(adapter.retryable, false);
});

test("failure messages are logged without RPC URLs", () => {
  const logged = loggableFailureMessage(
    "Invalid parameters were provided to the RPC method.\n\nURL: https://rpc.example/v2/secret-key\nDetails: No Signer available",
  );
  assert.equal(logged.includes("secret-key"), false);
  assert.equal(logged.includes("No Signer available"), true);
  assert.equal(logged.includes("\n"), false);
});
