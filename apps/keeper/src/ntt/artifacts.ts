import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { Hex } from "../types.js";

export interface NttArtifact {
  readonly commit: string;
  readonly bytecode: Hex;
}

export interface NttArtifacts {
  readonly nttManager: NttArtifact;
  readonly wormholeTransceiver: NttArtifact;
  readonly erc1967Proxy: NttArtifact;
}

/**
 * Creation bytecode of the official Wormhole NTT contracts, built by
 * scripts/contracts/build-ntt-artifacts.sh at one pinned commit. All three must come from that
 * same commit.
 */
export function loadNttArtifacts(
  directory = fileURLToPath(new URL("../../ntt-artifacts/", import.meta.url)),
): NttArtifacts {
  const load = (name: string): NttArtifact => {
    const parsed = JSON.parse(readFileSync(`${directory}${name}.json`, "utf8")) as {
      commit?: unknown;
      bytecode?: unknown;
    };
    if (typeof parsed.commit !== "string" || typeof parsed.bytecode !== "string") {
      throw new Error(`NTT artifact ${name} is malformed`);
    }
    if (!/^0x[0-9a-fA-F]+$/u.test(parsed.bytecode)) {
      throw new Error(`NTT artifact ${name} has no bytecode`);
    }
    return { commit: parsed.commit, bytecode: parsed.bytecode as Hex };
  };
  const artifacts = {
    nttManager: load("NttManager"),
    wormholeTransceiver: load("WormholeTransceiver"),
    erc1967Proxy: load("ERC1967Proxy"),
  };
  const commits = new Set(Object.values(artifacts).map((artifact) => artifact.commit));
  if (commits.size !== 1) throw new Error("NTT artifacts come from different commits");
  return artifacts;
}
