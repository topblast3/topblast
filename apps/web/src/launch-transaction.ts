import { encodeFunctionData, keccak256, stringToHex, zeroAddress } from "viem";

import type { LaunchDraft } from "./launch-form-state";

const launchFactoryAbi = [
  {
    type: "function",
    name: "launch",
    stateMutability: "payable",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "name", type: "string" },
          { name: "symbol", type: "string" },
          { name: "metadataURI", type: "string" },
          { name: "quote", type: "address" },
          { name: "feeRecipient", type: "address" },
          { name: "creatorFeeBps", type: "uint16" },
          {
            name: "feeDestination",
            type: "tuple",
            components: [
              { name: "kind", type: "uint8" },
              { name: "buybackBps", type: "uint16" },
            ],
          },
          { name: "openingBuyNative", type: "uint256" },
          { name: "openingBuyMinTokens", type: "uint256" },
        ],
      },
      { name: "imageHash", type: "bytes32" },
      { name: "userSalt", type: "bytes32" },
    ],
    outputs: [
      { name: "token", type: "address" },
      { name: "curve", type: "address" },
    ],
  },
] as const;

const emptyImageHash = `0x${"0".repeat(64)}` as const;

export function buildLaunchTransaction(draft: LaunchDraft, creator: `0x${string}`) {
  const metadataUri = buildMetadataUri(draft);
  const userSalt = keccak256(
    stringToHex(`${creator}:${Date.now()}:${crypto.randomUUID()}:${draft.symbol}`),
  );

  return encodeFunctionData({
    abi: launchFactoryAbi,
    functionName: "launch",
    args: [
      {
        name: draft.name.trim(),
        symbol: draft.symbol,
        metadataURI: metadataUri,
        quote: zeroAddress,
        feeRecipient: creator,
        creatorFeeBps: 100,
        feeDestination: { kind: 0, buybackBps: 0 },
        openingBuyNative: 0n,
        openingBuyMinTokens: 0n,
      },
      emptyImageHash,
      userSalt,
    ],
  });
}

export function buildMetadataUri(draft: LaunchDraft): string {
  const metadata = JSON.stringify({
    name: draft.name.trim(),
    symbol: draft.symbol,
    description: draft.description.trim(),
  });
  return `data:application/json,${encodeURIComponent(metadata)}`;
}
