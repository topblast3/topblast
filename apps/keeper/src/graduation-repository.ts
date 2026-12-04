import type { GraduationCandidate, GraduationRepository, Hex, OperationFailure } from "./types.js";

export interface SqlClient {
  query<Row>(statement: string, parameters: readonly unknown[]): Promise<readonly Row[]>;
  execute(statement: string, parameters: readonly unknown[]): Promise<number>;
}

interface CandidateRow {
  readonly chain_id: 4_663 | 46_630 | 99_901 | 99_801;
  readonly token_address: `0x${string}`;
  readonly curve_address: `0x${string}`;
  readonly attempt_count: number;
}

export interface GraduationRepositoryOptions {
  readonly chainId: 4_663 | 46_630 | 99_901 | 99_801;
  readonly workerId: string;
  readonly now: () => Date;
}

export class PostgresGraduationRepository implements GraduationRepository {
  readonly #database: SqlClient;
  readonly #options: GraduationRepositoryOptions;

  constructor(database: SqlClient, options: GraduationRepositoryOptions) {
    if (!isUuid(options.workerId)) throw new Error("Keeper worker ID must be a UUID");
    this.#database = database;
    this.#options = options;
  }

  async recoverCandidates(limit: number): Promise<readonly GraduationCandidate[]> {
    const rows = await this.#database.query<CandidateRow>(
      `select chain_id, token_address, curve_address, attempt_count
       from claim_topblast_graduation_candidates($1, $2, $3, $4)`,
      [this.#options.chainId, this.#options.workerId, limit, this.#options.now()],
    );
    return rows.map((row) => ({
      chainId: row.chain_id,
      token: row.token_address,
      curve: row.curve_address,
      attemptCount: row.attempt_count,
    }));
  }

  async markInProgress(candidate: GraduationCandidate): Promise<void> {
    await this.#update(
      candidate,
      `status = 'submitting', started_at = coalesce(started_at, $4),
       attempt_count = attempt_count + 1, failure_code = null, next_attempt_at = null`,
      [this.#options.now()],
    );
  }

  async markSubmitted(candidate: GraduationCandidate, transactionHash: Hex): Promise<void> {
    await this.#update(candidate, "transaction_hash = $4", [transactionHash]);
  }

  async markCompleted(candidate: GraduationCandidate, transactionHash: Hex | null): Promise<void> {
    await this.#update(
      candidate,
      `status = 'confirmed', transaction_hash = coalesce($4, transaction_hash),
       completed_at = $5, lease_owner = null, lease_expires_at = null`,
      [transactionHash, this.#options.now()],
    );
  }

  async scheduleRetry(
    candidate: GraduationCandidate,
    failure: OperationFailure,
    nextAttemptAt: Date,
  ): Promise<void> {
    await this.#update(
      candidate,
      `status = 'pending', failure_code = $4, next_attempt_at = $5,
       lease_owner = null, lease_expires_at = null`,
      [failure.code, nextAttemptAt],
    );
  }

  async markTerminalFailure(
    candidate: GraduationCandidate,
    failure: OperationFailure,
  ): Promise<void> {
    await this.#update(
      candidate,
      `status = 'failed', failure_code = $4, next_attempt_at = null,
       lease_owner = null, lease_expires_at = null`,
      [failure.code],
    );
  }

  async #update(
    candidate: GraduationCandidate,
    assignments: string,
    additionalParameters: readonly unknown[],
  ): Promise<void> {
    if (candidate.chainId !== this.#options.chainId) {
      throw new Error("Graduation candidate belongs to a different network");
    }
    const affected = await this.#database.execute(
      `update graduation_operations
       set ${assignments}, updated_at = now()
       where chain_id = $1 and token_address = $2 and lease_owner = $3`,
      [candidate.chainId, candidate.token, this.#options.workerId, ...additionalParameters],
    );
    if (affected !== 1) throw new Error("Graduation lease is missing or expired");
  }
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
}
