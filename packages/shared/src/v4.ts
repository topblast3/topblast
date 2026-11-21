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
