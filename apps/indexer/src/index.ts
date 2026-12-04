export * from "./backfill.js";
export * from "./decoder.js";
export * from "./events.js";
export * from "./processor.js";
export * from "./projector.js";

export const indexerService = {
  name: "topblast-indexer",
  supportedChainIds: [4_663, 46_630, 99_901, 99_801],
} as const;
