import type { Address, Hex } from "./types.js";

export interface TokenMetadata {
  readonly name: string;
  readonly symbol: string;
  readonly description: string;
  readonly imageUrl: string;
  readonly websiteUrl: string | null;
  readonly xUrl: string | null;
}

export interface OnChainTokenMetadata {
  readonly token: Address;
  readonly metadataUri: string;
  readonly metadataHash: Hex;
  readonly imageHash: Hex;
  readonly version: 2;
}

export function validateTokenMetadata(metadata: TokenMetadata): readonly string[] {
  const errors: string[] = [];

  if (metadata.name.trim().length < 1 || metadata.name.length > 64) {
    errors.push("Token name must contain 1 to 64 characters");
  }

  if (!/^[A-Z0-9]{1,12}$/u.test(metadata.symbol)) {
    errors.push("Token symbol must contain 1 to 12 uppercase alphanumeric characters");
  }

  if (metadata.description.length > 1_000) {
    errors.push("Token description must not exceed 1,000 characters");
  }

  if (!metadata.imageUrl.startsWith("ipfs://")) {
    errors.push("Token image must use an IPFS URI");
  }

  return errors;
}
