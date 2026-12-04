import type { Address, Hex } from "@topblast/shared";

import type { ApiResult } from "./api-result.js";

export interface IdentityRecord {
  readonly chainId: 4_663 | 46_630 | 99_901 | 99_801;
  readonly account: Address;
  readonly attestationId: Hex | null;
  readonly expiresAt: Date | null;
  readonly revoked: boolean;
}

export interface IdentityView {
  readonly account: Address;
  readonly status: "verified" | "unverified";
  readonly reason: "active" | "not-attested" | "revoked" | "expired";
  readonly attestationId: Hex | null;
  readonly expiresAt: Date | null;
}

export interface IdentityRepository {
  findByAccount(chainId: number, account: Address): Promise<IdentityRecord | null>;
}

export class IdentityService {
  constructor(
    private readonly repository: IdentityRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async get(chainId: number, account: Address): Promise<ApiResult<IdentityView>> {
    const record = await this.repository.findByAccount(chainId, account);
    return { ok: true, data: presentIdentity(account, record, this.now()) };
  }
}

function presentIdentity(account: Address, record: IdentityRecord | null, now: Date): IdentityView {
  if (record === null || record.attestationId === null) {
    return unverified(account, "not-attested");
  }
  if (record.revoked) return unverified(account, "revoked");
  if (record.expiresAt !== null && record.expiresAt.getTime() < now.getTime()) {
    return {
      ...unverified(account, "expired"),
      attestationId: record.attestationId,
      expiresAt: record.expiresAt,
    };
  }
  return {
    account,
    status: "verified",
    reason: "active",
    attestationId: record.attestationId,
    expiresAt: record.expiresAt,
  };
}

function unverified(account: Address, reason: IdentityView["reason"]): IdentityView {
  return { account, status: "unverified", reason, attestationId: null, expiresAt: null };
}
