import adapterAbiJson from "@topblast/contracts/abi/TopBlastV4GraduationAdapter.json" with { type: "json" };
import curveAbiJson from "@topblast/contracts/abi/TopBlastCurve.json" with { type: "json" };
import factoryAbiJson from "@topblast/contracts/abi/TopBlastLaunchFactory.json" with { type: "json" };
import feeVaultAbiJson from "@topblast/contracts/abi/TopBlastFeeVault.json" with { type: "json" };
import identityRegistryAbiJson from "@topblast/contracts/abi/TopBlastIdentityRegistry.json" with { type: "json" };
import { decodeEventLog, type Abi } from "viem";

import type {
  Address,
  EventLocation,
  Hex,
  PositionBurnedEvent,
  TokenLaunchedEvent,
  TopBlastEvent,
} from "./events.js";

export type ContractKind =
  "factory" | "curve" | "fee-vault" | "graduation-adapter" | "identity-registry";

export interface TrackedLog {
  readonly kind: ContractKind;
  readonly location: EventLocation;
  readonly topics: readonly Hex[];
  readonly data: Hex;
}

export interface EventEnricher {
  enrichLaunch(
    location: EventLocation,
    event: {
      readonly token: Address;
      readonly curve: Address;
      readonly creator: Address;
      readonly symbol: string;
      readonly launchId: Hex;
    },
  ): Promise<TokenLaunchedEvent>;
  enrichPositionBurn(
    location: EventLocation,
    event: {
      readonly token: Address;
      readonly positionId: bigint;
      readonly burnedTokens: bigint;
      readonly nativeRefund: bigint;
    },
  ): Promise<PositionBurnedEvent>;
}

const abis: Readonly<Record<ContractKind, Abi>> = {
  factory: factoryAbiJson as Abi,
  curve: curveAbiJson as Abi,
  "fee-vault": feeVaultAbiJson as Abi,
  "graduation-adapter": adapterAbiJson as Abi,
  "identity-registry": identityRegistryAbiJson as Abi,
};

export async function decodeTrackedLog(
  log: TrackedLog,
  enricher: EventEnricher,
): Promise<readonly TopBlastEvent[]> {
  const decoded = decodeEventLog({
    abi: abis[log.kind],
    topics: [...log.topics] as [Hex, ...Hex[]],
    data: log.data,
    strict: true,
  });
  const args = asArguments(decoded.args);
  const eventName = decoded.eventName;
  if (eventName === undefined) throw new Error("Decoded event name is missing");

  if (log.kind === "factory" && eventName === "TokenLaunched") {
    return [
      await enricher.enrichLaunch(log.location, {
        token: address(args, "token"),
        curve: address(args, "curve"),
        creator: address(args, "creator"),
        symbol: text(args, "symbol"),
        launchId: hex(args, "launchId"),
      }),
    ];
  }
  if (log.kind === "curve") return decodeCurveEvent(eventName, args, log.location);
  if (log.kind === "fee-vault") return decodeFeeEvent(eventName, args, log.location);
  if (log.kind === "identity-registry" && eventName === "AttestationUpdated") {
    return [
      envelope(eventName, log.location, {
        account: address(args, "account"),
        attestationId: hex(args, "attestationId"),
        expiresAt: integer(args, "expiresAt"),
      }),
    ];
  }
  if (log.kind === "graduation-adapter" && eventName === "PositionBurned") {
    return [
      await enricher.enrichPositionBurn(log.location, {
        token: address(args, "token"),
        positionId: integer(args, "positionId"),
        burnedTokens: integer(args, "burnedTokens"),
        nativeRefund: integer(args, "nativeRefund"),
      }),
    ];
  }
  return [];
}

function decodeCurveEvent(
  eventName: string,
  args: Readonly<Record<string, unknown>>,
  location: EventLocation,
): readonly TopBlastEvent[] {
  if (eventName === "CurveTrade") {
    return [
      envelope("CurveTrade", location, {
        token: address(args, "token"),
        recipient: address(args, "recipient"),
        isBuy: boolean(args, "isBuy"),
        nativeAmount: integer(args, "nativeAmount"),
        tokenAmount: integer(args, "tokenAmount"),
        nativeRaised: integer(args, "nativeRaised"),
      }),
    ];
  }
  if (eventName === "ProtectedPurchaseRecorded") {
    return [
      envelope("ProtectedPurchaseRecorded", location, {
        token: address(args, "token"),
        recipient: address(args, "recipient"),
        amount: integer(args, "amount"),
        cumulative: integer(args, "cumulative"),
      }),
    ];
  }
  if (eventName === "GraduationThresholdReached") {
    return [
      graduationEnvelope(
        eventName,
        location,
        address(args, "token"),
        null,
        integer(args, "nativeRaised"),
        null,
      ),
    ];
  }
  if (eventName === "GraduationAttempted") {
    return [graduationEnvelope(eventName, location, address(args, "token"), null, null, null)];
  }
  if (eventName === "Graduated") {
    return [
      graduationEnvelope(
        eventName,
        location,
        address(args, "token"),
        address(args, "pool"),
        integer(args, "nativeAmount"),
        integer(args, "tokenAmount"),
      ),
    ];
  }
  return [];
}

function decodeFeeEvent(
  eventName: string,
  args: Readonly<Record<string, unknown>>,
  location: EventLocation,
): readonly TopBlastEvent[] {
  if (eventName === "CreatorFeeDeposited") {
    return [
      envelope(eventName, location, {
        token: address(args, "token"),
        beneficiary: address(args, "creator"),
        amount: integer(args, "amount"),
      }),
    ];
  }
  if (eventName === "ProtocolFeeDeposited") {
    return [
      envelope(eventName, location, {
        token: address(args, "token"),
        beneficiary: null,
        amount: integer(args, "treasuryAmount") + integer(args, "buybackAmount"),
      }),
    ];
  }
  if (eventName === "ProtectionFeeDeposited") {
    return [
      envelope(eventName, location, {
        token: address(args, "token"),
        beneficiary: null,
        amount: integer(args, "amount"),
      }),
    ];
  }
  return [];
}

function graduationEnvelope(
  name: "GraduationThresholdReached" | "GraduationAttempted" | "Graduated",
  location: EventLocation,
  token: Address,
  pool: Address | null,
  nativeAmount: bigint | null,
  tokenAmount: bigint | null,
): TopBlastEvent {
  return envelope(name, location, {
    token,
    curve: location.contractAddress,
    pool,
    nativeAmount,
    tokenAmount,
  });
}

function envelope(
  name: TopBlastEvent["name"],
  location: EventLocation,
  args: TopBlastEvent["args"],
): TopBlastEvent {
  return { name, location, args } as TopBlastEvent;
}

function asArguments(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Decoded event arguments are invalid");
  }
  return value as Readonly<Record<string, unknown>>;
}

function field(args: Readonly<Record<string, unknown>>, name: string): unknown {
  const value = args[name];
  if (value === undefined) throw new Error(`Decoded event is missing ${name}`);
  return value;
}

function address(args: Readonly<Record<string, unknown>>, name: string): Address {
  const value = field(args, name);
  if (typeof value !== "string" || !/^0x[a-fA-F0-9]{40}$/u.test(value)) {
    throw new Error(`Decoded ${name} is not an address`);
  }
  return value as Address;
}

function hex(args: Readonly<Record<string, unknown>>, name: string): Hex {
  const value = field(args, name);
  if (typeof value !== "string" || !/^0x[a-fA-F0-9]+$/u.test(value)) {
    throw new Error(`Decoded ${name} is not hexadecimal data`);
  }
  return value as Hex;
}

function integer(args: Readonly<Record<string, unknown>>, name: string): bigint {
  const value = field(args, name);
  if (typeof value !== "bigint") throw new Error(`Decoded ${name} is not an integer`);
  return value;
}

function text(args: Readonly<Record<string, unknown>>, name: string): string {
  const value = field(args, name);
  if (typeof value !== "string") throw new Error(`Decoded ${name} is not text`);
  return value;
}

function boolean(args: Readonly<Record<string, unknown>>, name: string): boolean {
  const value = field(args, name);
  if (typeof value !== "boolean") throw new Error(`Decoded ${name} is not a boolean`);
  return value;
}
