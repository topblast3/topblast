import { randomUUID } from "node:crypto";

import pg from "pg";
import { createPublicClient, createWalletClient, http, parseAbi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { loadNttArtifacts } from "./ntt/artifacts.js";
import { chainScopedValue, nttChains, parseNttPolicy, type NttChainId } from "./ntt/config.js";
import { NttExpander } from "./ntt/expand-flow.js";
import { monitorToken } from "./ntt/monitor.js";
import { PostgresNttExpansionRepository } from "./ntt/repository.js";
import { ViemNttGateway } from "./ntt/viem-gateway.js";

/**
 * NTT Mode keeper: one process for both chains (Robinhood 4663 and Elysium 99901), because a
 * token's expansion touches both. Disabled unless TOPBLAST_NTT_KEEPER_ENABLED=true.
 * Env: DATABASE_URL, DATABASE_SCHEMA, TOPBLAST_NTT_KEEPER_PRIVATE_KEY (deploys and wires, then
 * hands ownership away), TOPBLAST_RPC_URL (4663), TOPBLAST_RPC_URL_99901,
 * TOPBLAST_NTT_TOKEN_DEPLOYER_ADDRESS, TOPBLAST_NTT_OWNER_ADDRESS (multisig) and
 * TOPBLAST_NTT_PAUSER_ADDRESS (pause guardian), each with an optional _99901 override for Elysium, optional TOPBLAST_NTT_RATE_LIMIT_BPS (default 500)
 * and TOPBLAST_NTT_PILOT_ALLOW_EOA_OWNER (pilot only). With TOPBLAST_NTT_PAUSER_PRIVATE_KEY (and
 * _99901; the pause guardian's own keys, never the deployer's) it also watches every open bridge and pauses
 * both managers when the two chains together hold more than the fixed 1B supply.
 */
if (process.env.TOPBLAST_NTT_KEEPER_ENABLED?.trim() !== "true") {
  console.log("Topblast NTT keeper is disabled by configuration");
  setInterval(() => console.log("Topblast NTT keeper remains disabled"), 300_000);
} else {
  await start();
}

async function start() {
  const policy = parseNttPolicy(process.env);
  const account = privateKeyToAccount(required("TOPBLAST_NTT_KEEPER_PRIVATE_KEY") as Hex);
  const tokenDeployer = required("TOPBLAST_NTT_TOKEN_DEPLOYER_ADDRESS") as `0x${string}`;
  const artifacts = loadNttArtifacts();
  const rpc: Record<NttChainId, string> = {
    4_663: required("TOPBLAST_RPC_URL"),
    99_901: required("TOPBLAST_RPC_URL_99901"),
  };
  const gateways = {} as Record<NttChainId, ViemNttGateway>;
  for (const chainId of [4_663, 99_901] as const) {
    const publicClient = createPublicClient({ transport: http(rpc[chainId]) });
    if ((await publicClient.getChainId()) !== chainId) {
      throw new Error(`RPC for chain ${chainId} serves another chain`);
    }
    gateways[chainId] = new ViemNttGateway({
      chainId,
      wormholeChainId: nttChains[chainId].wormholeChainId,
      tokenDeployer,
      artifacts,
      publicClient,
      walletClient: createWalletClient({ account, transport: http(rpc[chainId]) }),
      account,
    });
  }

  const schema = process.env.DATABASE_SCHEMA?.trim() || "public";
  if (!/^[a-z_][a-z0-9_]*$/u.test(schema)) throw new Error("Invalid DATABASE_SCHEMA");
  const pool = new pg.Pool({
    connectionString: required("DATABASE_URL"),
    max: 2,
    ssl: { rejectUnauthorized: false },
  });
  pool.on("connect", (client) => {
    client.query(`set search_path to "${schema}"`).catch(() => process.exit(1));
  });
  const repository = new PostgresNttExpansionRepository(
    {
      async query(statement, parameters) {
        return (await pool.query(statement, [...parameters])).rows;
      },
      async execute(statement, parameters) {
        return (await pool.query(statement, [...parameters])).rowCount ?? 0;
      },
    },
    randomUUID(),
    () => new Date(),
  );
  const expander = new NttExpander(gateways, repository, policy);
  // Pause guardian keys, per chain (TOPBLAST_NTT_PAUSER_PRIVATE_KEY, _99901 falls back to it).
  const pausers = Object.fromEntries(
    ([4_663, 99_901] as const).map((chainId) => {
      const key = chainScopedValue(process.env, "TOPBLAST_NTT_PAUSER_PRIVATE_KEY", chainId);
      const signer = key ? privateKeyToAccount(key as Hex) : null;
      if (signer && signer.address.toLowerCase() !== policy.pausers[chainId].toLowerCase()) {
        throw new Error(`Pause guardian key does not match its address on chain ${chainId}`);
      }
      return [chainId, signer];
    }),
  ) as Record<NttChainId, ReturnType<typeof privateKeyToAccount> | null>;
  const clients = Object.fromEntries(
    ([4_663, 99_901] as const).map((chainId) => {
      const signer = pausers[chainId];
      return [
        chainId,
        {
          public: createPublicClient({ transport: http(rpc[chainId]) }),
          wallet: signer ? createWalletClient({ account: signer, transport: http(rpc[chainId]) }) : null,
          signer,
        },
      ];
    }),
  ) as Record<
    NttChainId,
    {
      public: ReturnType<typeof createPublicClient>;
      wallet: ReturnType<typeof createWalletClient> | null;
      signer: ReturnType<typeof privateKeyToAccount> | null;
    }
  >;
  const erc20 = parseAbi(["function totalSupply() view returns (uint256)", "function pause()"]);
  const monitor = async () => {
    if (!clients[4_663].signer || !clients[99_901].signer) return;
    for (const open of await repository.listOpen()) {
      const homeId = open.homeChainId === 99_901 ? 99_901 : 4_663;
      const spokeId = homeId === 4_663 ? 99_901 : 4_663;
      const side = (chain: "home" | "spoke") => clients[chain === "home" ? homeId : spokeId];
      const verdict = await monitorToken(
        {
          totalSupply: (chain, token) =>
            side(chain).public.readContract({ address: token, abi: erc20, functionName: "totalSupply" }),
          async pause(chain, manager) {
            const { wallet, signer } = side(chain);
            if (!wallet || !signer) return;
            const hash = await wallet.writeContract({ account: signer, chain: null, address: manager, abi: erc20, functionName: "pause" });
            await side(chain).public.waitForTransactionReceipt({ hash });
          },
        },
        { token: open.token, homeManager: open.home, spokeManager: open.spoke },
      );
      if (verdict.kind === "anomaly") {
        console.error(JSON.stringify({ service: "topblast-ntt-keeper", chainId: homeId, chainName: nttChains[homeId].name, alert: "supply-anomaly-paused", token: open.token, excess: verdict.excess.toString() }));
      }
    }
  };

  const cycle = async () => {
    for (const expansion of await repository.claim(5)) {
      try {
        const status = await expander.run(expansion);
        console.log(JSON.stringify({ service: "topblast-ntt-keeper", chainId: expansion.homeChainId, chainName: nttChains[expansion.homeChainId].name, token: expansion.token, status }));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown NTT keeper error";
        console.error(JSON.stringify({ service: "topblast-ntt-keeper", chainId: expansion.homeChainId, chainName: nttChains[expansion.homeChainId].name, token: expansion.token, error: message }));
        await repository.scheduleRetry(expansion.token, message, new Date(Date.now() + 60_000));
      }
    }
  };
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await cycle();
      await monitor();
    } catch (error) {
      console.error("Topblast NTT keeper cycle failed", error instanceof Error ? error.message : error);
    } finally {
      running = false;
    }
  };
  console.log(`Topblast NTT keeper active as ${account.address}`);
  await tick();
  setInterval(() => void tick(), 30_000);
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}
