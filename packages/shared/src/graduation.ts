import type { Address, Hex } from "./types.js";

export type GraduationStatus = "active" | "graduating" | "graduated" | "failed";

export interface GraduationRecord {
  readonly token: Address;
  readonly curve: Address;
  readonly status: GraduationStatus;
  readonly thresholdReachedAtBlock: bigint | null;
  readonly transactionHash: Hex | null;
  readonly positionId: bigint | null;
  readonly lpBurned: boolean;
}

export type GraduationFailureCode =
  | "threshold-not-reached"
  | "graduation-unavailable"
  | "invalid-result"
  | "graduation-in-progress"
  | "transaction-failed";

export interface GraduationFailure {
  readonly code: GraduationFailureCode;
  readonly retryable: boolean;
  readonly message: string;
}

export function isTerminalGraduationStatus(status: GraduationStatus): boolean {
  return status === "graduated" || status === "failed";
}
