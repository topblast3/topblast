import type { Address, Hex } from "./types.js";

export interface LaunchEconomics {
  readonly creatorFeeBps: number;
  readonly openingBuyWei: bigint;
  readonly graduationThresholdWei: bigint;
}

export interface LaunchRequest {
  readonly creator: Address;
  readonly recipient: Address;
  readonly name: string;
  readonly symbol: string;
  readonly metadataUri: string;
  readonly imageHash: Hex;
  readonly attestation: Hex;
  readonly economics: LaunchEconomics;
}

export type LaunchStatus =
  "preparing" | "awaiting-signature" | "submitting" | "confirmed" | "failed";

export function validateLaunchEconomics(economics: LaunchEconomics): readonly string[] {
  const errors: string[] = [];

  if (!Number.isInteger(economics.creatorFeeBps) || economics.creatorFeeBps < 0) {
    errors.push("Creator fee must be a non-negative integer");
  }

  if (economics.creatorFeeBps > 1_000) {
    errors.push("Creator fee must not exceed 10 percent");
  }

  if (economics.openingBuyWei < 0n) {
    errors.push("Opening buy must not be negative");
  }

  if (economics.graduationThresholdWei <= 0n) {
    errors.push("Graduation threshold must be positive");
  }

  return errors;
}
