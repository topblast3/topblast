import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  parseAbi,
  stringToHex,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

const registryAbi = parseAbi([
  "function setAttestation(address account, bytes32 attestationId, uint64 expiresAt)",
  "function attestations(address account) view returns (bytes32 id, uint64 expiresAt)",
  "function attester() view returns (address)",
]);

/** Attestations are renewed by signing in again; this keeps stale identities from lingering. */
const defaultTtlDays = 180;
const challengeTtlMs = 10 * 60_000;

export interface AttesterConfiguration {
  readonly chainId: number;
  readonly rpcUrl: string;
  readonly identityRegistry: Address;
  /** ATTESTER_V2 key. Never logged or returned. */
  readonly attesterPrivateKey: Hex;
  readonly ttlDays?: number;
}

export interface AttestationChallenge {
  readonly account: Address;
  readonly chainId: number;
  readonly nonce: string;
  readonly message: string;
  readonly expiresAt: number;
}

export type AttestationOutcome =
  | { readonly status: "attested"; readonly transactionHash: Hex; readonly expiresAt: number }
  | { readonly status: "already-attested"; readonly expiresAt: number };

const networkNames: Readonly<Record<number, string>> = {
  4_663: "Robinhood Chain",
  46_630: "Robinhood Chain Testnet",
  99_901: "Elysium",
  99_801: "Elysium Testnet",
};

/** The exact text the creator's wallet signs; it binds the X account, wallet, chain and nonce. */
export function attestationMessage(input: {
  handle: string;
  account: Address;
  chainId: number;
  nonce: string;
  issuedAt: Date;
}): string {
  const network = networkNames[input.chainId] ?? `chain ${input.chainId}`;
  return [
    "Topblast creator identity",
    "",
    `Link the X account @${input.handle} to this wallet on ${network}.`,
    "This signature does not send a transaction or cost gas.",
    "",
    `Wallet: ${input.account}`,
    `Chain ID: ${input.chainId}`,
    `Nonce: ${input.nonce}`,
    `Issued at: ${input.issuedAt.toISOString()}`,
  ].join("\n");
}

export function createChallenge(
  handle: string,
  account: Address,
  chainId: number,
  nonce: string,
  now = new Date(),
): AttestationChallenge {
  return {
    account,
    chainId,
    nonce,
    message: attestationMessage({ handle, account, chainId, nonce, issuedAt: now }),
    expiresAt: now.getTime() + challengeTtlMs,
  };
}

/** Attestation ID derived from the immutable X user ID, so a handle rename keeps it. */
export function xAttestationId(xUserId: string): Hex {
  return keccak256(stringToHex(`topblast:x:${xUserId}`));
}

export function createAttester(configuration: AttesterConfiguration) {
  const transport = http(configuration.rpcUrl);
  const publicClient = createPublicClient({ transport });
  const account = privateKeyToAccount(configuration.attesterPrivateKey);
  const walletClient = createWalletClient({ account, transport });
  const ttlSeconds = BigInt((configuration.ttlDays ?? defaultTtlDays) * 24 * 60 * 60);
  const registry = { address: configuration.identityRegistry, abi: registryAbi } as const;

  return {
    /** EOA signatures and ERC-1271 smart wallets are both accepted. */
    async verifySignature(wallet: Address, message: string, signature: Hex): Promise<boolean> {
      try {
        return await publicClient.verifyMessage({ address: wallet, message, signature });
      } catch {
        return false;
      }
    },

    async attest(wallet: Address, xUserId: string): Promise<AttestationOutcome> {
      const id = xAttestationId(xUserId);
      const now = BigInt(Math.floor(Date.now() / 1_000));
      const [current, currentExpiry] = await publicClient.readContract({
        ...registry,
        functionName: "attestations",
        args: [wallet],
      });
      // Same X account and still valid for at least 30 days: nothing to send.
      if (current === id && (currentExpiry === 0n || currentExpiry > now + 30n * 86_400n)) {
        return { status: "already-attested", expiresAt: Number(currentExpiry) };
      }
      const expiresAt = now + ttlSeconds;
      const transactionHash = await walletClient.writeContract({
        ...registry,
        functionName: "setAttestation",
        args: [wallet, id, expiresAt],
        chain: null,
      });
      const receipt = await publicClient.waitForTransactionReceipt({
        hash: transactionHash,
        timeout: 45_000,
      });
      if (receipt.status !== "success") throw new Error("Attestation transaction reverted.");
      return { status: "attested", transactionHash, expiresAt: Number(expiresAt) };
    },

    /** Checks at startup that this key is the registry's attester (logs only the outcome). */
    async isConfiguredAttester(): Promise<boolean> {
      try {
        const attester = await publicClient.readContract({ ...registry, functionName: "attester" });
        return attester.toLowerCase() === account.address.toLowerCase();
      } catch {
        return false;
      }
    },
  };
}

export type Attester = ReturnType<typeof createAttester>;
