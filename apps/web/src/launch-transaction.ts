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

export interface PreparedLaunchMetadata {
  readonly uri: string;
  readonly imageHash: `0x${string}`;
}

export function buildLaunchTransaction(
  draft: LaunchDraft,
  creator: `0x${string}`,
  metadata: PreparedLaunchMetadata,
) {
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
        metadataURI: metadata.uri,
        quote: zeroAddress,
        feeRecipient: creator,
        creatorFeeBps: 100,
        feeDestination: { kind: 0, buybackBps: 0 },
        openingBuyNative: 0n,
        openingBuyMinTokens: 0n,
      },
      metadata.imageHash,
      userSalt,
    ],
  });
}

export function buildMetadataDocument(draft: LaunchDraft, imageUri: string) {
  const telegram = draft.telegram.trim();
  const metadata = JSON.stringify({
    name: draft.name.trim(),
    symbol: draft.symbol,
    description: draft.description.trim(),
    image: imageUri,
    links: {
      website: draft.website.trim(),
      x: draft.xProfile.trim(),
      ...(telegram ? { telegram: normalizeTelegram(telegram) } : {}),
    },
  });
  return metadata;
}

function normalizeTelegram(value: string): string {
  return value.startsWith("@") ? `https://t.me/${value.slice(1)}` : value;
}
