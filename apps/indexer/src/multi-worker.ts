import { spawn, type ChildProcess } from "node:child_process";

import { waitWhileComingSoon } from "./coming-soon.js";

await waitWhileComingSoon(process.env.TOPBLAST_COMING_SOON);

const primaryChain = process.env.TOPBLAST_CHAIN_ID?.trim() || "4663";
const additionalChains = (process.env.TOPBLAST_ADDITIONAL_CHAIN_IDS ?? "")
  .split(",")
  .map((value) => value.trim())
  .filter((value) => value.length > 0 && value !== primaryChain);

const chainIds = [primaryChain, ...additionalChains];
const children = new Set<ChildProcess>();
let shuttingDown = false;

for (const chainId of chainIds) {
  startWorker(chainId);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    shuttingDown = true;
    for (const child of children) child.kill(signal);
  });
}

function startWorker(chainId: string) {
  if (shuttingDown) return;
  const child = spawn(process.execPath, ["--import", "tsx", "src/worker.ts"], {
    env: { ...process.env, TOPBLAST_CHAIN_ID: chainId },
    stdio: "inherit",
  });
  children.add(child);
  child.once("exit", (code) => {
    children.delete(child);
    if (shuttingDown) return;
    console.error(`Indexer worker for chain ${chainId} exited (${code ?? "signal"}); restarting`);
    setTimeout(() => startWorker(chainId), 5_000);
  });
}
