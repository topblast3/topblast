export type Address = `0x${string}`;
export type Hex = `0x${string}`;

export interface EventLocation {
  readonly chainId: 4_663 | 46_630 | 99_901 | 99_801;
  readonly blockNumber: bigint;
  readonly blockHash: Hex;
  readonly blockTimestamp: Date;
  readonly transactionHash: Hex;
  readonly logIndex: number;
  readonly contractAddress: Address;
}

interface EventEnvelope<Name extends string, Args> {
  readonly name: Name;
  readonly location: EventLocation;
  readonly args: Args;
}

export type TokenLaunchedEvent = EventEnvelope<
  "TokenLaunched",
  {
    readonly token: Address;
    readonly curve: Address;
    readonly creator: Address;
    readonly feeRecipient: Address;
    readonly quote: Address | null;
    readonly name: string;
    readonly symbol: string;
    readonly metadataUri: string;
    readonly metadataHash: Hex;
    readonly imageHash: Hex;
    readonly creatorFeeBps: number;
    readonly launchId: Hex;
  }
>;

export type CurveTradeEvent = EventEnvelope<
  "CurveTrade",
  {
    readonly token: Address;
    readonly recipient: Address;
    readonly isBuy: boolean;
    readonly nativeAmount: bigint;
    readonly tokenAmount: bigint;
    readonly nativeRaised: bigint;
  }
>;

export type ProtectedPurchaseEvent = EventEnvelope<
  "ProtectedPurchaseRecorded",
  {
    readonly token: Address;
    readonly recipient: Address;
    readonly amount: bigint;
    readonly cumulative: bigint;
  }
>;

export type FeeEvent = EventEnvelope<
  "CreatorFeeDeposited" | "ProtocolFeeDeposited" | "ProtectionFeeDeposited",
  {
    readonly token: Address | null;
    readonly beneficiary: Address | null;
    readonly amount: bigint;
  }
>;

export type GraduationEvent = EventEnvelope<
  "GraduationThresholdReached" | "GraduationAttempted" | "Graduated",
  {
    readonly token: Address;
    readonly curve: Address;
    readonly pool: Address | null;
    readonly nativeAmount: bigint | null;
    readonly tokenAmount: bigint | null;
  }
>;

export type PositionBurnedEvent = EventEnvelope<
  "PositionBurned",
  {
    readonly token: Address;
    readonly positionId: bigint;
    readonly pool: Address;
    readonly destination: Address;
    readonly burnedTokens: bigint;
    readonly nativeRefund: bigint;
  }
>;

export type IdentityAttestationEvent = EventEnvelope<
  "AttestationUpdated",
  {
    readonly account: Address;
    readonly attestationId: Hex;
    readonly expiresAt: bigint;
  }
>;

export type TopBlastEvent =
  | TokenLaunchedEvent
  | CurveTradeEvent
  | ProtectedPurchaseEvent
  | FeeEvent
  | GraduationEvent
  | PositionBurnedEvent
  | IdentityAttestationEvent;

export function eventKey(event: TopBlastEvent): string {
  const { chainId, transactionHash, logIndex } = event.location;
  return `${chainId}:${transactionHash.toLowerCase()}:${logIndex}`;
}
