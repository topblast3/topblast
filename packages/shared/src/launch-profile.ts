import { robinhoodChainIds } from "./chains.js";
import type { NetworkStage } from "./types.js";

export interface LaunchProfile {
  readonly stage: NetworkStage;
  readonly chainId: number;
  readonly graduationThresholdWei: bigint;
  readonly virtualNativeReserveWei: bigint;
  readonly virtualTokenReserveWei: bigint;
  readonly v4LpFeeBps: 0;
  readonly v4TickSpacing: 60;
  readonly lpDisposition: "burn";
  readonly residualNativeDestination: "treasury";
}

const tokenSupplyWei = 1_000_000_000n * 10n ** 18n;

export const robinhoodLaunchProfiles = {
  mainnet: {
    stage: "mainnet",
    chainId: robinhoodChainIds.mainnet,
    graduationThresholdWei: 620_000_000_000_000_000n,
    virtualNativeReserveWei: 248_000_000_000_000_000n,
    virtualTokenReserveWei: tokenSupplyWei,
    v4LpFeeBps: 0,
    v4TickSpacing: 60,
    lpDisposition: "burn",
    residualNativeDestination: "treasury",
  },
  testnet: {
    stage: "testnet",
    chainId: robinhoodChainIds.testnet,
    graduationThresholdWei: 100_000_000_000_000_000n,
    virtualNativeReserveWei: 40_000_000_000_000_000n,
    virtualTokenReserveWei: tokenSupplyWei,
    v4LpFeeBps: 0,
    v4TickSpacing: 60,
    lpDisposition: "burn",
    residualNativeDestination: "treasury",
  },
} as const satisfies Record<NetworkStage, LaunchProfile>;

export function graduationMarketCapNativeWei(profile: LaunchProfile): bigint {
  const finalVirtualReserve = profile.virtualNativeReserveWei + profile.graduationThresholdWei;
  return (finalVirtualReserve * finalVirtualReserve) / profile.virtualNativeReserveWei;
}

export function graduationMarketCapUsd(profile: LaunchProfile, nativeUsdPrice: number): number {
  if (!Number.isFinite(nativeUsdPrice) || nativeUsdPrice <= 0) {
    throw new Error("Native USD price must be a positive finite number");
  }

  const nativeMarketCap = Number(graduationMarketCapNativeWei(profile)) / 1e18;
  return nativeMarketCap * nativeUsdPrice;
}
