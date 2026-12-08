import { spawn, type ChildProcess } from "node:child_process";

const primaryChain = process.env.TOPBLAST_CHAIN_ID?.trim() || "4663";
const additionalChains = (process.env.TOPBLAST_ADDITIONAL_CHAIN_IDS ?? "")
  .split(",")
  .map((value) => value.trim())
  .filter((value) => value.length > 0 && value !== primaryChain);

const children = new Set<ChildProcess>();
let shuttingDown = false;

for (const chainId of [primaryChain, ...additionalChains]) {
  startWorker(`graduation-${chainId}`, "src/worker.ts", { TOPBLAST_CHAIN_ID: chainId });
}
startWorker("ntt", "src/ntt-worker.ts", {});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    shuttingDown = true;
    for (const child of children) child.kill(signal);
  });
}

function startWorker(label: string, script: string, extraEnv: Record<string, string>) {
  if (shuttingDown) return;
  const child = spawn(process.execPath, ["--import", "tsx", script], {
    env: { ...process.env, ...extraEnv },
    stdio: "inherit",
  });
  children.add(child);
  child.once("exit", (code) => {
    children.delete(child);
    if (shuttingDown) return;
    console.error(`Keeper worker (${label}) exited (${code ?? "signal"}); restarting`);
    setTimeout(() => startWorker(label, script, extraEnv), 5_000);
  });
}
