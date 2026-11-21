export interface BlockRange {
  readonly fromBlock: bigint;
  readonly toBlock: bigint;
}

export interface BackfillOptions {
  readonly fromBlock: bigint;
  readonly toBlock: bigint;
  readonly maxBlocksPerRequest: bigint;
}

export function createBackfillRanges(options: BackfillOptions): readonly BlockRange[] {
  const { fromBlock, toBlock, maxBlocksPerRequest } = options;
  if (fromBlock < 0n || toBlock < fromBlock) {
    throw new Error("Backfill range is invalid");
  }
  if (maxBlocksPerRequest < 1n || maxBlocksPerRequest > 2_000n) {
    throw new Error("Backfill batch size must be between 1 and 2,000 blocks");
  }

  const ranges: BlockRange[] = [];
  let cursor = fromBlock;
  while (cursor <= toBlock) {
    const rangeEnd = minBigInt(cursor + maxBlocksPerRequest - 1n, toBlock);
    ranges.push({ fromBlock: cursor, toBlock: rangeEnd });
    cursor = rangeEnd + 1n;
  }
  return ranges;
}

function minBigInt(left: bigint, right: bigint): bigint {
  return left < right ? left : right;
}
