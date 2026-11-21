export interface RpcChainIdentity {
  readonly expectedChainId: number;
  readonly actualChainId: number;
}

export function parseRpcChainId(value: unknown): number {
  if (typeof value !== "string" || !/^0x[0-9a-f]+$/iu.test(value)) {
    throw new Error("RPC eth_chainId result must be a hexadecimal string");
  }

  const chainId = Number.parseInt(value.slice(2), 16);

  if (!Number.isSafeInteger(chainId) || chainId <= 0) {
    throw new Error("RPC eth_chainId result is outside the supported integer range");
  }

  return chainId;
}

export function assertRpcChainIdentity(identity: RpcChainIdentity): void {
  if (identity.actualChainId !== identity.expectedChainId) {
    throw new Error(
      `RPC chain ID ${identity.actualChainId} does not match expected chain ID ${identity.expectedChainId}`,
    );
  }
}
