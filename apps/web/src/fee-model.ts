export const protocolFeeBps = 100;
export const maximumCreatorFeeBps = 1_000;
export const buybackShareBps = 8_000;

export interface FeeBreakdown {
  readonly tradeAmount: number;
  readonly protocolFee: number;
  readonly creatorFee: number;
  readonly buybackAllocation: number;
  readonly treasuryAllocation: number;
  readonly netTradeAmount: number;
}

export function calculateFeeBreakdown(tradeAmount: number, creatorFeeBps: number): FeeBreakdown {
  const amount = finiteNonNegative(tradeAmount);
  const creatorBps = Math.min(maximumCreatorFeeBps, Math.max(0, creatorFeeBps));
  const protocolFee = (amount * protocolFeeBps) / 10_000;
  const creatorFee = (amount * creatorBps) / 10_000;
  const buybackAllocation = (protocolFee * buybackShareBps) / 10_000;
  const treasuryAllocation = (protocolFee * (10_000 - buybackShareBps)) / 10_000;

  return {
    tradeAmount: amount,
    protocolFee,
    creatorFee,
    buybackAllocation,
    treasuryAllocation,
    netTradeAmount: amount - protocolFee - creatorFee,
  };
}

function finiteNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}
