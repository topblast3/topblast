import type { Hex, TopBlastEvent } from "./events.js";

export interface IndexedBlock {
  readonly chainId: 4_663 | 46_630 | 99_901 | 99_801;
  readonly number: bigint;
  readonly hash: Hex;
  readonly parentHash: Hex;
  readonly timestamp: Date;
}

export interface Checkpoint {
  readonly blockNumber: bigint;
  readonly blockHash: Hex;
}

export interface IndexerStore {
  getCheckpoint(chainId: number): Promise<Checkpoint | null>;
  findCanonicalBlock(chainId: number, blockHash: Hex): Promise<Checkpoint | null>;
  rollbackAfter(chainId: number, blockNumber: bigint): Promise<void>;
  commitBlock(block: IndexedBlock, events: readonly TopBlastEvent[]): Promise<void>;
}

export interface BlockProcessorOptions {
  readonly deploymentBlock: bigint;
  readonly maxReorganizationDepth: bigint;
}

export type BlockResult = "committed" | "duplicate" | "before-deployment";

export class BlockProcessor {
  readonly #store: IndexerStore;
  readonly #options: BlockProcessorOptions;

  constructor(store: IndexerStore, options: BlockProcessorOptions) {
    validateOptions(options);
    this.#store = store;
    this.#options = options;
  }

  async process(block: IndexedBlock, events: readonly TopBlastEvent[]): Promise<BlockResult> {
    if (block.number < this.#options.deploymentBlock) return "before-deployment";
    validateEvents(block, events);

    const checkpoint = await this.#store.getCheckpoint(block.chainId);
    if (!checkpoint) {
      await this.#store.commitBlock(block, events);
      return "committed";
    }
    if (block.number === checkpoint.blockNumber && block.hash === checkpoint.blockHash) {
      return "duplicate";
    }

    await this.#reconcileParent(block, checkpoint);
    await this.#store.commitBlock(block, events);
    return "committed";
  }

  async #reconcileParent(block: IndexedBlock, checkpoint: Checkpoint): Promise<void> {
    if (block.number === checkpoint.blockNumber + 1n && block.parentHash === checkpoint.blockHash) {
      return;
    }

    const ancestor = await this.#store.findCanonicalBlock(block.chainId, block.parentHash);
    if (!ancestor || block.number !== ancestor.blockNumber + 1n) {
      throw new Error("Indexer received a block gap or an unknown reorganization parent");
    }

    const depth = checkpoint.blockNumber - ancestor.blockNumber;
    if (depth < 0n || depth > this.#options.maxReorganizationDepth) {
      throw new Error("Reorganization exceeds the configured rollback depth");
    }
    await this.#store.rollbackAfter(block.chainId, ancestor.blockNumber);
  }
}

function validateOptions(options: BlockProcessorOptions): void {
  if (options.deploymentBlock < 0n) throw new Error("Deployment block cannot be negative");
  if (options.maxReorganizationDepth < 1n || options.maxReorganizationDepth > 1_000n) {
    throw new Error("Reorganization depth must be between 1 and 1,000 blocks");
  }
}

function validateEvents(block: IndexedBlock, events: readonly TopBlastEvent[]): void {
  for (const event of events) {
    const location = event.location;
    if (
      location.chainId !== block.chainId ||
      location.blockNumber !== block.number ||
      location.blockHash !== block.hash
    ) {
      throw new Error("Event location does not match its containing block");
    }
  }
}
