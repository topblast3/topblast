import { getAddress } from "viem";

import type { V4InfrastructureAddresses } from "./deployment.js";

export const robinhoodMainnetV4 = {
  poolManager: getAddress("0x8366a39cc670b4001a1121b8f6a443a643e40951"),
  positionManager: getAddress("0x58daec3116aae6d93017baaea7749052e8a04fa7"),
  universalRouter: getAddress("0x8876789976decbfcbbbe364623c63652db8c0904"),
  permit2: getAddress("0x000000000022d473030f116ddee9f6b43ac78ba3"),
  stateView: getAddress("0xf3334192d15450cdd385c8b70e03f9a6bd9e673b"),
  quoter: getAddress("0x8dc178efb8111bb0973dd9d722ebeff267c98f94"),
} as const satisfies V4InfrastructureAddresses;

export const robinhoodMainnetWrappedNative = getAddress(
  "0x0bd7d308f8e1639fab988df18a8011f41eacad73",
);

/** Canonical wrapped HYPE on Elysium testnet (Kinetiq contract-addresses page). */
export const elysiumTestnetWrappedNative = getAddress(
  "0xcd57f65c2b0e5881cfc2e609f7cd53b746e1f234",
);

/**
 * Official Uniswap v4 on Elysium mainnet (99901), from the Uniswap v4 deployments page.
 * Uniswap lists no Elysium testnet (99801) deployment.
 */
export const elysiumMainnetV4 = {
  poolManager: getAddress("0xe2e105d3f7209a9da11f83ccf3e7398a753823f1"),
  positionManager: getAddress("0x1d1c51b9d07fd27d36412a2b66cc23d19eb3e518"),
  universalRouter: getAddress("0x1b341fdd55d56f8e08409a2c25ddfad93eb03c1a"),
  permit2: getAddress("0x000000000022d473030f116ddee9f6b43ac78ba3"),
  stateView: getAddress("0x27ed73ae0652fdcf71d6793412a7525f32be9dfe"),
  quoter: getAddress("0x379f556c5a748bd7cc9baf0f7a344094ac1814f5"),
} as const satisfies V4InfrastructureAddresses;

/** Canonical WHYPE on Elysium mainnet (Uniswap interface and universal-router Elysium config). */
export const elysiumMainnetWrappedNative = getAddress(
  "0xba876237b0f021a6c6d852d6c26e107997cc5e81",
);
