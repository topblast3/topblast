import { eventKey, type TopBlastEvent } from "./events.js";

export interface DatabaseMutation {
  readonly table: string;
  readonly operation: "insert" | "upsert" | "update";
  readonly idempotencyKey: string;
  readonly values: Readonly<Record<string, unknown>>;
}

type Projector = (event: TopBlastEvent) => readonly DatabaseMutation[];

const projectors: Readonly<Record<TopBlastEvent["name"], Projector>> = {
  TokenLaunched: projectTokenLaunch,
  CurveTrade: projectCurveTrade,
  ProtectedPurchaseRecorded: projectProtectedPurchase,
  CreatorFeeDeposited: projectFee,
  ProtocolFeeDeposited: projectFee,
  ProtectionFeeDeposited: projectFee,
  GraduationThresholdReached: projectGraduation,
  GraduationAttempted: projectGraduation,
  Graduated: projectGraduation,
  PositionBurned: projectPositionBurn,
  AttestationUpdated: projectIdentityAttestation,
};

export function projectEvent(event: TopBlastEvent): readonly DatabaseMutation[] {
  return projectors[event.name](event);
}

function projectTokenLaunch(event: TopBlastEvent): readonly DatabaseMutation[] {
  if (event.name !== "TokenLaunched") return [];
  return [
    mutation(event, "tokens", "upsert", {
      chainId: event.location.chainId,
      tokenAddress: event.args.token,
      curveAddress: event.args.curve,
      creatorAddress: event.args.creator,
      feeRecipient: event.args.feeRecipient,
      quoteAddress: event.args.quote,
      name: event.args.name,
      symbol: event.args.symbol,
      metadataUri: event.args.metadataUri,
      metadataHash: event.args.metadataHash,
      imageHash: event.args.imageHash,
      creatorFeeBps: event.args.creatorFeeBps,
      launchBlock: event.location.blockNumber,
      launchTransactionHash: event.location.transactionHash,
      launchedAt: event.location.blockTimestamp,
      lifecycleStatus: "active",
    }),
  ];
}

function projectCurveTrade(event: TopBlastEvent): readonly DatabaseMutation[] {
  if (event.name !== "CurveTrade") return [];
  return [
    mutation(event, "trades", "insert", {
      chainId: event.location.chainId,
      tokenAddress: event.args.token,
      curveAddress: event.location.contractAddress,
      recipientAddress: event.args.recipient,
      side: event.args.isBuy ? "buy" : "sell",
      nativeAmount: event.args.nativeAmount,
      tokenAmount: event.args.tokenAmount,
      nativeRaisedAfter: event.args.nativeRaised,
    }),
    mutation(event, "tokens", "update", {
      chainId: event.location.chainId,
      tokenAddress: event.args.token,
      nativeRaised: event.args.nativeRaised,
    }),
  ];
}

function projectProtectedPurchase(event: TopBlastEvent): readonly DatabaseMutation[] {
  if (event.name !== "ProtectedPurchaseRecorded") return [];
  return [
    mutation(event, "protected_purchases", "insert", {
      chainId: event.location.chainId,
      tokenAddress: event.args.token,
      recipientAddress: event.args.recipient,
      tokenAmount: event.args.amount,
      cumulativeTokenAmount: event.args.cumulative,
    }),
  ];
}

function projectFee(event: TopBlastEvent): readonly DatabaseMutation[] {
  if (
    event.name !== "CreatorFeeDeposited" &&
    event.name !== "ProtocolFeeDeposited" &&
    event.name !== "ProtectionFeeDeposited"
  ) {
    return [];
  }
  const feeType = event.name.replace("FeeDeposited", "").toLowerCase();
  return [
    mutation(event, "fee_entries", "insert", {
      chainId: event.location.chainId,
      tokenAddress: event.args.token,
      beneficiaryAddress: event.args.beneficiary,
      feeType,
      direction: "accrual",
      amount: event.args.amount,
    }),
  ];
}

function projectGraduation(event: TopBlastEvent): readonly DatabaseMutation[] {
  if (
    event.name !== "GraduationThresholdReached" &&
    event.name !== "GraduationAttempted" &&
    event.name !== "Graduated"
  ) {
    return [];
  }
  const status = graduationStatus(event.name);
  const thresholdReachedAt =
    event.name === "GraduationThresholdReached" ? event.location.blockTimestamp : null;
  return [
    mutation(event, "graduation_operations", "upsert", {
      chainId: event.location.chainId,
      tokenAddress: event.args.token,
      curveAddress: event.args.curve,
      poolAddress: event.args.pool,
      status,
      ...(thresholdReachedAt === null ? {} : { thresholdReachedAt }),
    }),
    mutation(event, "tokens", "update", {
      chainId: event.location.chainId,
      tokenAddress: event.args.token,
      lifecycleStatus: status === "confirmed" ? "graduated" : "graduating",
      graduationPool: event.args.pool,
    }),
  ];
}

function projectPositionBurn(event: TopBlastEvent): readonly DatabaseMutation[] {
  if (event.name !== "PositionBurned") return [];
  return [
    mutation(event, "lp_dispositions", "upsert", {
      chainId: event.location.chainId,
      tokenAddress: event.args.token,
      poolAddress: event.args.pool,
      positionId: event.args.positionId,
      disposition: "burned",
      destinationAddress: event.args.destination,
      burnedTokenAmount: event.args.burnedTokens,
      nativeRefundAmount: event.args.nativeRefund,
    }),
    mutation(event, "burns", "insert", {
      chainId: event.location.chainId,
      assetAddress: event.args.token,
      amount: event.args.burnedTokens,
      burnType: "graduation_residual",
    }),
  ];
}

function projectIdentityAttestation(event: TopBlastEvent): readonly DatabaseMutation[] {
  if (event.name !== "AttestationUpdated") return [];
  return [
    {
      table: "identities",
      operation: "upsert",
      idempotencyKey: eventKey(event),
      values: {
        chainId: event.location.chainId,
        accountAddress: event.args.account,
        attestationId: event.args.attestationId,
        expiresAt: expirationDate(event.args.expiresAt),
        revoked: /^0x0{64}$/u.test(event.args.attestationId),
        lastTransactionHash: event.location.transactionHash,
        lastBlockNumber: event.location.blockNumber,
      },
    },
  ];
}

function expirationDate(timestamp: bigint): Date | null {
  if (timestamp === 0n) return null;
  const milliseconds = Number(timestamp * 1_000n);
  if (!Number.isSafeInteger(milliseconds)) throw new Error("Identity expiration is out of range");
  return new Date(milliseconds);
}

function mutation(
  event: TopBlastEvent,
  table: string,
  operation: DatabaseMutation["operation"],
  values: Readonly<Record<string, unknown>>,
): DatabaseMutation {
  return {
    table,
    operation,
    idempotencyKey: eventKey(event),
    values: {
      ...values,
      transactionHash: event.location.transactionHash,
      logIndex: event.location.logIndex,
      blockNumber: event.location.blockNumber,
      blockTimestamp: event.location.blockTimestamp,
    },
  };
}

function graduationStatus(
  eventName: "GraduationThresholdReached" | "GraduationAttempted" | "Graduated",
): "threshold_reached" | "submitting" | "confirmed" {
  if (eventName === "Graduated") return "confirmed";
  return eventName === "GraduationAttempted" ? "submitting" : "threshold_reached";
}
