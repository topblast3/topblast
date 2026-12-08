import type { SqlClient } from "../graduation-repository.js";
import type { Address } from "../types.js";
import { isNttChainId } from "./config.js";
import type { NttExpansion, NttExpansionStatus, NttExpansionStore } from "./expand-flow.js";

interface ExpansionRow {
  readonly token_address: Address;
  readonly home_chain_id: number;
  readonly launch_salt: `0x${string}`;
  readonly name: string;
  readonly symbol: string;
  readonly metadata_uri: string;
  readonly image_hash: `0x${string}`;
  readonly progress: Partial<NttExpansion> | null;
}

/** ntt_expansions (supabase/migrations/0006_ntt_expansions.sql). */
export class PostgresNttExpansionRepository implements NttExpansionStore {
  readonly #database: SqlClient;
  readonly #workerId: string;
  readonly #now: () => Date;

  constructor(database: SqlClient, workerId: string, now: () => Date) {
    this.#database = database;
    this.#workerId = workerId;
    this.#now = now;
  }

  async claim(limit: number): Promise<readonly NttExpansion[]> {
    const rows = await this.#database.query<ExpansionRow>(
      `select token_address, home_chain_id, launch_salt, name, symbol, metadata_uri, image_hash,
              progress
       from claim_topblast_ntt_expansions($1, $2, $3)`,
      [this.#workerId, limit, this.#now()],
    );
    return rows.flatMap((row) => {
      if (!isNttChainId(row.home_chain_id)) return [];
      const progress = row.progress ?? {};
      return [
        {
          home: {},
          spoke: {},
          ...progress,
          token: row.token_address,
          salt: row.launch_salt,
          homeChainId: row.home_chain_id,
          name: row.name,
          symbol: row.symbol,
          metadataURI: row.metadata_uri,
          imageHash: row.image_hash,
        },
      ];
    });
  }

  async save(expansion: NttExpansion, status: NttExpansionStatus): Promise<void> {
    await this.#database.execute(
      `update ntt_expansions
       set progress = $2::jsonb, status = $3, last_error = null, next_attempt_at = null,
           updated_at = $4,
           lease_owner = case when $3 = 'in-progress' then lease_owner else null end,
           lease_expires_at = case when $3 = 'in-progress' then lease_expires_at else null end
       where token_address = $1 and lease_owner = $5`,
      [expansion.token, JSON.stringify(progressOf(expansion)), status, this.#now(), this.#workerId],
    );
  }

  /** Tokens whose bridge is open, for the supply monitor. */
  async listOpen(): Promise<readonly { token: Address; home: Address; spoke: Address; homeChainId: number }[]> {
    const rows = await this.#database.query<{
      token_address: Address;
      home_chain_id: number;
      progress: Partial<NttExpansion> | null;
    }>(
      `select token_address, home_chain_id, progress from ntt_expansions
       where (progress ->> 'opened')::boolean is true`,
      [],
    );
    return rows.flatMap((row) => {
      const home = row.progress?.home?.manager;
      const spoke = row.progress?.spoke?.manager;
      return home && spoke
        ? [{ token: row.token_address, home, spoke, homeChainId: row.home_chain_id }]
        : [];
    });
  }

  async scheduleRetry(token: Address, error: string, nextAttemptAt: Date): Promise<void> {
    await this.#database.execute(
      `update ntt_expansions
       set attempt_count = attempt_count + 1, last_error = $2, next_attempt_at = $3,
           lease_owner = null, lease_expires_at = null, updated_at = $4
       where token_address = $1 and lease_owner = $5`,
      [token, error.slice(0, 500), nextAttemptAt, this.#now(), this.#workerId],
    );
  }
}

function progressOf(expansion: NttExpansion): Record<string, unknown> {
  return {
    spokeDeployed: expansion.spokeDeployed,
    home: expansion.home,
    spoke: expansion.spoke,
    opened: expansion.opened,
    ownershipTransferred: expansion.ownershipTransferred,
  };
}
