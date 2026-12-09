import { setInterval } from "node:timers/promises";

export async function waitWhileComingSoon(value: string | undefined): Promise<void> {
  if (value !== "true") return;

  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  console.log("Topblast indexer is paused during Coming Soon. No RPC requests will be sent.");

  try {
    for await (const _ of setInterval(60_000, undefined, { signal: controller.signal })) {
      // Railway restarts the service with the new environment when the flag changes.
    }
  } catch (error) {
    if (!controller.signal.aborted) throw error;
    process.exit(0);
  }
}
