import {
  type Account,
  encodeAbiParameters,
  encodeFunctionData,
  parseAbi,
  type PublicClient,
  type WalletClient,
} from "viem";

import type { Address, Hex } from "../types.js";
import { CONSISTENCY_FINALIZED, type NttChainId, toBytes32 } from "./config.js";
import type { NttArtifacts } from "./artifacts.js";
import type { NttChainGateway, NttExpansion } from "./expand-flow.js";

/** ManagerBase.Mode.BURNING */
const MODE_BURNING = 1;

const tokenDeployerAbi = parseAbi([
  "function deploySpoke(bytes32 salt, string name, string symbol, string metadataURI, bytes32 imageHash, uint256 homeChainId) returns (address)",
  "function setMinter(address token, address nttManager)",
  "function homeChainIdOf(address token) view returns (uint256)",
  "function predictTokenAddress(bytes32 salt) view returns (address)",
  "function predictTokenAddress(bytes32 salt, uint256 homeChainId) view returns (address)",
]);
const erc20SupplyAbi = parseAbi(["function totalSupply() view returns (uint256)"]);
const managerAbi = parseAbi([
  "function initialize() payable",
  "function setTransceiver(address transceiver)",
  "function getThreshold() view returns (uint8)",
  "function setThreshold(uint8 threshold)",
  "function pause()",
  "function unpause()",
  "function setPeer(uint16 peerChainId, bytes32 peerContract, uint8 decimals, uint256 inboundLimit)",
  "function setOutboundLimit(uint256 limit)",
  "function transferPauserCapability(address newPauser)",
  "function transferOwnership(address newOwner)",
]);
const transceiverAbi = parseAbi([
  "function initialize() payable",
  "function setWormholePeer(uint16 peerChainId, bytes32 peerContract) payable",
  "function setIsWormholeEvmChain(uint16 chainId, bool isEvm)",
]);
const safeAbi = parseAbi([
  "function getThreshold() view returns (uint256)",
  "function getOwners() view returns (address[])",
]);
const managerConstructor = [
  { type: "address" },
  { type: "uint8" },
  { type: "uint16" },
  { type: "uint64" },
  { type: "bool" },
] as const;
const transceiverConstructor = [
  { type: "address" },
  { type: "address" },
  { type: "uint8" },
  { type: "uint8" },
  { type: "uint16" },
  { type: "address" },
] as const;

export interface ViemNttGatewayOptions {
  readonly chainId: NttChainId;
  readonly wormholeChainId: number;
  readonly tokenDeployer: Address;
  readonly artifacts: NttArtifacts;
  readonly publicClient: PublicClient;
  readonly walletClient: WalletClient;
  /** The keeper signer itself (never just an address): public RPCs cannot sign. */
  readonly account: Account;
}

/**
 * Sends the keeper's NTT transactions on one chain. The keeper account deploys each NttManager
 * and Transceiver implementation itself, because NTT's initialize() accepts only the account
 * that deployed the implementation.
 */
export class ViemNttGateway implements NttChainGateway {
  readonly chainId: NttChainId;
  readonly #options: ViemNttGatewayOptions;

  constructor(options: ViemNttGatewayOptions) {
    this.chainId = options.chainId;
    this.#options = options;
  }

  async hasCode(target: Address): Promise<boolean> {
    const code = await this.#options.publicClient.getCode({ address: target });
    return code !== undefined && code !== "0x";
  }

  async verifySpokeSlot(token: Address, expectedHomeChainId: NttChainId): Promise<void> {
    const [recordedHomeChainId, totalSupply] = await Promise.all([
      this.#options.publicClient.readContract({
        address: this.#options.tokenDeployer,
        abi: tokenDeployerAbi,
        functionName: "homeChainIdOf",
        args: [token],
      }),
      this.#options.publicClient.readContract({
        address: token,
        abi: erc20SupplyAbi,
        functionName: "totalSupply",
      }),
    ]);

    if (recordedHomeChainId !== BigInt(expectedHomeChainId)) {
      throw new Error(
        `Refusing to wire spoke token ${token} on chain ${this.chainId}: homeChainIdOf=${recordedHomeChainId}, expected ${expectedHomeChainId}`,
      );
    }
    if (totalSupply !== 0n) {
      throw new Error(
        `Refusing to wire spoke token ${token} on chain ${this.chainId}: pre-existing non-zero totalSupply=${totalSupply}`,
      );
    }
  }

  async deploySpokeToken(expansion: NttExpansion): Promise<Address> {
    let predicted: Address;
    try {
      predicted = await this.#options.publicClient.readContract({
        address: this.#options.tokenDeployer,
        abi: tokenDeployerAbi,
        functionName: "predictTokenAddress",
        args: [expansion.salt, BigInt(expansion.homeChainId)],
      });
    } catch {
      predicted = await this.#options.publicClient.readContract({
        address: this.#options.tokenDeployer,
        abi: tokenDeployerAbi,
        functionName: "predictTokenAddress",
        args: [expansion.salt],
      });
    }
    await this.#call(
      this.#options.tokenDeployer,
      encodeFunctionData({
        abi: tokenDeployerAbi,
        functionName: "deploySpoke",
        args: [
          expansion.salt,
          expansion.name,
          expansion.symbol,
          expansion.metadataURI,
          expansion.imageHash,
          BigInt(expansion.homeChainId),
        ],
      }),
    );
    return predicted;
  }

  async deployManager(token: Address, rateLimitDurationSeconds: bigint): Promise<Address> {
    const implementation = await this.#deploy(
      this.#options.artifacts.nttManager.bytecode,
      encodeAbiParameters(managerConstructor, [
        token,
        MODE_BURNING,
        this.#options.wormholeChainId,
        rateLimitDurationSeconds,
        false,
      ]),
    );
    return this.#proxy(implementation, managerAbi);
  }

  async deployTransceiver(manager: Address, wormholeCore: Address): Promise<Address> {
    const implementation = await this.#deploy(
      this.#options.artifacts.wormholeTransceiver.bytecode,
      encodeAbiParameters(transceiverConstructor, [
        manager,
        wormholeCore,
        CONSISTENCY_FINALIZED,
        0,
        0,
        "0x0000000000000000000000000000000000000000",
      ]),
    );
    return this.#proxy(implementation, transceiverAbi);
  }

  async attachTransceiverAndPause(manager: Address, transceiver: Address): Promise<void> {
    await this.#manager(manager, "setTransceiver", [transceiver]);
    const threshold = await this.#options.publicClient.readContract({
      address: manager,
      abi: managerAbi,
      functionName: "getThreshold",
    });
    if (threshold === 0) await this.#manager(manager, "setThreshold", [1]);
    await this.#manager(manager, "pause", []);
  }

  async setMinter(token: Address, manager: Address): Promise<void> {
    await this.#call(
      this.#options.tokenDeployer,
      encodeFunctionData({ abi: tokenDeployerAbi, functionName: "setMinter", args: [token, manager] }),
    );
  }

  async setPeers(input: Parameters<NttChainGateway["setPeers"]>[0]): Promise<void> {
    await this.#manager(input.manager, "setPeer", [
      input.peerWormholeChainId,
      toBytes32(input.peerManager),
      input.peerDecimals,
      input.inboundLimit,
    ]);
    await this.#manager(input.manager, "setOutboundLimit", [input.outboundLimit]);
    await this.#call(
      input.transceiver,
      encodeFunctionData({
        abi: transceiverAbi,
        functionName: "setWormholePeer",
        args: [input.peerWormholeChainId, toBytes32(input.peerTransceiver)],
      }),
    );
    await this.#call(
      input.transceiver,
      encodeFunctionData({
        abi: transceiverAbi,
        functionName: "setIsWormholeEvmChain",
        args: [input.peerWormholeChainId, true],
      }),
    );
  }

  async transferPauser(manager: Address, pauser: Address): Promise<void> {
    await this.#manager(manager, "transferPauserCapability", [pauser]);
  }

  async unpause(manager: Address): Promise<void> {
    await this.#manager(manager, "unpause", []);
  }

  async transferOwnership(manager: Address, owner: Address): Promise<void> {
    await this.#manager(manager, "transferOwnership", [owner]);
  }

  async isMultisig(account: Address): Promise<boolean> {
    if (!(await this.hasCode(account))) return false;
    try {
      const [threshold, owners] = await Promise.all([
        this.#options.publicClient.readContract({
          address: account,
          abi: safeAbi,
          functionName: "getThreshold",
        }),
        this.#options.publicClient.readContract({
          address: account,
          abi: safeAbi,
          functionName: "getOwners",
        }),
      ]);
      return threshold > 0n && BigInt(owners.length) >= threshold;
    } catch {
      return false;
    }
  }

  async #proxy(
    implementation: Address,
    abi: typeof managerAbi | typeof transceiverAbi,
  ): Promise<Address> {
    const proxy = await this.#deploy(
      this.#options.artifacts.erc1967Proxy.bytecode,
      encodeAbiParameters([{ type: "address" }, { type: "bytes" }], [implementation, "0x"]),
    );
    await this.#call(proxy, encodeFunctionData({ abi, functionName: "initialize" }));
    return proxy;
  }

  async #manager(
    manager: Address,
    functionName: (typeof managerAbi)[number]["name"],
    args: readonly unknown[],
  ): Promise<void> {
    await this.#call(
      manager,
      encodeFunctionData({ abi: managerAbi, functionName, args } as Parameters<
        typeof encodeFunctionData
      >[0]),
    );
  }

  async #deploy(bytecode: Hex, constructorArguments: Hex): Promise<Address> {
    const hash = await this.#options.walletClient.sendTransaction({
      account: this.#options.account,
      chain: null,
      data: `${bytecode}${constructorArguments.slice(2)}` as Hex,
    });
    const receipt = await this.#options.publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success" || !receipt.contractAddress) {
      throw new Error(`NTT deployment reverted on chain ${this.chainId}`);
    }
    return receipt.contractAddress;
  }

  async #call(to: Address, data: Hex): Promise<void> {
    const hash = await this.#options.walletClient.sendTransaction({
      account: this.#options.account,
      chain: null,
      to,
      data,
    });
    const receipt = await this.#options.publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") {
      throw new Error(`NTT transaction to ${to} reverted on chain ${this.chainId}`);
    }
  }
}
