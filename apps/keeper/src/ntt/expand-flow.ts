import type { Address } from "../types.js";
import {
  type NttChainId,
  type NttPolicy,
  RATE_LIMIT_DURATION_SECONDS,
  TOKEN_DECIMALS,
  nttChains,
  otherChain,
  rateLimitAmount,
} from "./config.js";

/** One chain's side of a token's NTT setup. */
export interface NttSide {
  readonly manager?: Address;
  readonly transceiver?: Address;
  readonly minterSet?: boolean;
  readonly peerSet?: boolean;
  readonly pauserSet?: boolean;
}

/** Everything a graduated NTT token needs before its bridge opens, saved after every step. */
export interface NttExpansion {
  readonly token: Address;
  /** The launch salt from NttTokenDeployed on the home chain. */
  readonly salt: `0x${string}`;
  readonly homeChainId: NttChainId;
  readonly name: string;
  readonly symbol: string;
  readonly metadataURI: string;
  readonly imageHash: `0x${string}`;
  readonly spokeDeployed?: boolean;
  readonly home: NttSide;
  readonly spoke: NttSide;
  readonly opened?: boolean;
  readonly ownershipTransferred?: boolean;
}

export type NttExpansionStatus =
  | "in-progress"
  | "awaiting-multisig"
  | "completed";

/** Writes for one chain. Every call waits for its receipt and throws if it reverted. */
export interface NttChainGateway {
  readonly chainId: NttChainId;
  hasCode(target: Address): Promise<boolean>;
  /**
   * Verifies that an already-deployed contract at `token` on this spoke chain is a legitimate
   * zero-supply spoke for `expectedHomeChainId` (not a duplicate "home" token with minted supply).
   */
  verifySpokeSlot(token: Address, expectedHomeChainId: NttChainId): Promise<void>;
  /** Deploys the spoke token through TopBlastNttTokenDeployer.deploySpoke. */
  deploySpokeToken(expansion: NttExpansion): Promise<Address>;
  /** Deploys a burning-mode NttManager implementation + ERC1967 proxy and initializes it. */
  deployManager(token: Address, rateLimitDurationSeconds: bigint): Promise<Address>;
  /** Deploys a WormholeTransceiver implementation + proxy for a manager and initializes it. */
  deployTransceiver(manager: Address, wormholeCore: Address): Promise<Address>;
  /** setTransceiver, a threshold of 1, then pause: the bridge stays shut until it is wired. */
  attachTransceiverAndPause(manager: Address, transceiver: Address): Promise<void>;
  /** TopBlastNttTokenDeployer.setMinter(token, manager). */
  setMinter(token: Address, manager: Address): Promise<void>;
  setPeers(input: {
    manager: Address;
    transceiver: Address;
    peerWormholeChainId: number;
    peerManager: Address;
    peerTransceiver: Address;
    peerDecimals: number;
    inboundLimit: bigint;
    outboundLimit: bigint;
  }): Promise<void>;
  transferPauser(manager: Address, pauser: Address): Promise<void>;
  unpause(manager: Address): Promise<void>;
  /** NttManager.transferOwnership also moves every transceiver to the new owner. */
  transferOwnership(manager: Address, owner: Address): Promise<void>;
  /** True for a contract that answers like a Safe (threshold > 0, owners >= threshold). */
  isMultisig(account: Address): Promise<boolean>;
}

export interface NttExpansionStore {
  save(expansion: NttExpansion, status: NttExpansionStatus): Promise<void>;
}

/**
 * Takes a graduated NTT token from "home chain only" to "bridge open, owned by the multisig".
 * Every step is saved before the next one starts, so a crash or revert resumes where it stopped.
 * The keeper never keeps owner rights: it opens the bridge only when the configured owner is a
 * multisig (or the pilot flag allows an EOA), and hands ownership over in the same run.
 */
export class NttExpander {
  readonly #gateways: Readonly<Record<NttChainId, NttChainGateway>>;
  readonly #store: NttExpansionStore;
  readonly #policy: NttPolicy;

  constructor(
    gateways: Readonly<Record<NttChainId, NttChainGateway>>,
    store: NttExpansionStore,
    policy: NttPolicy,
  ) {
    this.#gateways = gateways;
    this.#store = store;
    this.#policy = policy;
  }

  async run(start: NttExpansion): Promise<NttExpansionStatus> {
    let state = start;
    const homeId = state.homeChainId;
    const spokeId = otherChain(homeId);
    const home = this.#gateways[homeId];
    const spoke = this.#gateways[spokeId];
    const save = async (next: NttExpansion) => {
      state = next;
      await this.#store.save(state, "in-progress");
    };

    // Checked before any transaction, so the keeper never ends up holding owner rights over a
    // half-built bridge while it waits for a multisig.
    const ownerIsMultisig =
      (await home.isMultisig(this.#policy.owners[homeId])) &&
      (await spoke.isMultisig(this.#policy.owners[spokeId]));
    if (!ownerIsMultisig && !this.#policy.allowEoaOwner) {
      await this.#store.save(state, "awaiting-multisig");
      return "awaiting-multisig";
    }

    if (!state.spokeDeployed) {
      if (!(await spoke.hasCode(state.token))) {
        const deployed = await spoke.deploySpokeToken(state);
        if (deployed.toLowerCase() !== state.token.toLowerCase()) {
          throw new Error("Spoke token address differs from the home token");
        }
      } else {
        await spoke.verifySpokeSlot(state.token, state.homeChainId);
      }
      await save({ ...state, spokeDeployed: true });
    } else if (!state.spoke.manager && (await spoke.hasCode(state.token))) {
      await spoke.verifySpokeSlot(state.token, state.homeChainId);
    }

    for (const [key, gateway] of [
      ["home", home],
      ["spoke", spoke],
    ] as const) {
      let side = state[key];
      if (!side.manager) {
        side = {
          ...side,
          manager: await gateway.deployManager(state.token, RATE_LIMIT_DURATION_SECONDS),
        };
        await save({ ...state, [key]: side });
      }
      if (!side.transceiver) {
        const manager = side.manager as Address;
        const transceiver = await gateway.deployTransceiver(
          manager,
          nttChains[gateway.chainId].wormholeCore,
        );
        await gateway.attachTransceiverAndPause(manager, transceiver);
        side = { ...side, transceiver };
        await save({ ...state, [key]: side });
      }
      if (!side.minterSet) {
        await gateway.setMinter(state.token, side.manager as Address);
        await save({ ...state, [key]: { ...side, minterSet: true } });
      }
    }

    const limit = rateLimitAmount(this.#policy.rateLimitBps);
    for (const [key, gateway, peerKey, peerId] of [
      ["home", home, "spoke", spokeId],
      ["spoke", spoke, "home", homeId],
    ] as const) {
      const side = state[key];
      const peer = state[peerKey];
      if (!side.peerSet) {
        await gateway.setPeers({
          manager: side.manager as Address,
          transceiver: side.transceiver as Address,
          peerWormholeChainId: nttChains[peerId].wormholeChainId,
          peerManager: peer.manager as Address,
          peerTransceiver: peer.transceiver as Address,
          peerDecimals: TOKEN_DECIMALS,
          inboundLimit: limit,
          outboundLimit: limit,
        });
        await save({ ...state, [key]: { ...side, peerSet: true } });
      }
    }

    for (const [key, gateway] of [
      ["home", home],
      ["spoke", spoke],
    ] as const) {
      const side = state[key];
      if (!side.pauserSet) {
        await gateway.transferPauser(side.manager as Address, this.#policy.pausers[gateway.chainId]);
        await save({ ...state, [key]: { ...side, pauserSet: true } });
      }
    }

    if (!state.opened) {
      await home.unpause(state.home.manager as Address);
      await spoke.unpause(state.spoke.manager as Address);
      await save({ ...state, opened: true });
    }
    if (!state.ownershipTransferred) {
      await home.transferOwnership(state.home.manager as Address, this.#policy.owners[homeId]);
      await spoke.transferOwnership(state.spoke.manager as Address, this.#policy.owners[spokeId]);
      state = { ...state, ownershipTransferred: true };
    }
    await this.#store.save(state, "completed");
    return "completed";
  }
}
