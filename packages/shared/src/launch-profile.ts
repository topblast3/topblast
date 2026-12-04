import { elysiumChainIds, robinhoodChainIds } from "./chains.js";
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

/**
 * Elysium curve calibration in HYPE (docs/adr/0003-elysium-multichain.md). Mainnet targets the
 * same ~$5,000 graduation market cap as Robinhood: 4.9 x 18 HYPE = 88.2 HYPE, about $5,490 at
 * $62.25 per HYPE. The virtual reserve stays at 40% of the threshold. Testnet keeps the Robinhood
 * testnet-to-mainnet ratio (about 1:6) so graduation is reachable with faucet HYPE.
 */
export const elysiumLaunchProfiles = {
  mainnet: {
    stage: "mainnet",
    chainId: elysiumChainIds.mainnet,
    graduationThresholdWei: 18_000_000_000_000_000_000n,
    virtualNativeReserveWei: 7_200_000_000_000_000_000n,
    virtualTokenReserveWei: tokenSupplyWei,
    v4LpFeeBps: 0,
    v4TickSpacing: 60,
    lpDisposition: "burn",
    residualNativeDestination: "treasury",
  },
  testnet: {
    stage: "testnet",
    chainId: elysiumChainIds.testnet,
    graduationThresholdWei: 3_000_000_000_000_000_000n,
    virtualNativeReserveWei: 1_200_000_000_000_000_000n,
    virtualTokenReserveWei: tokenSupplyWei,
    v4LpFeeBps: 0,
    v4TickSpacing: 60,
    lpDisposition: "burn",
    residualNativeDestination: "treasury",
  },
} as const satisfies Record<NetworkStage, LaunchProfile>;

/** Launch profile for any supported chain, or null when its calibration is not approved yet. */
export function launchProfileForChain(chainId: number): LaunchProfile | null {
  const profiles: readonly LaunchProfile[] = [
    robinhoodLaunchProfiles.testnet,
    robinhoodLaunchProfiles.mainnet,
    elysiumLaunchProfiles.testnet,
    elysiumLaunchProfiles.mainnet,
  ];
  return profiles.find((profile) => profile.chainId === chainId) ?? null;
}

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
