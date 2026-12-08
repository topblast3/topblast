import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { defineRailway, github, group, preserve, project, service } from "railway/iac";

const source = github("topblast3/topblast", { branch: "main" });

interface BootstrapManifest {
  readonly chainId: number;
  readonly stage: "testnet" | "mainnet";
  readonly deploymentBlock: number;
  readonly core: {
    readonly factory: string;
    readonly hook: string;
    readonly identityRegistry: string;
  };
  readonly v4: {
    readonly poolManager: string;
    readonly positionManager: string;
    readonly permit2: string;
    readonly universalRouter: string;
  };
  readonly configuration: {
    readonly lpFee: number;
    readonly tickSpacing: number;
  };
}

interface NttBootstrapManifest {
  readonly chainId: number;
  readonly ntt: {
    readonly tokenDeployer: string;
    readonly factory: string;
    readonly hook: string;
  };
}

function loadJson<T>(fileName: string): T {
  return JSON.parse(readFileSync(resolve(process.cwd(), "deploy", fileName), "utf8")) as T;
}

const robinhoodTestnet = loadJson<BootstrapManifest>("robinhood-testnet-bootstrap.json");
const robinhoodMainnet = loadJson<BootstrapManifest>("robinhood-mainnet-bootstrap.json");
const elysiumMainnet = loadJson<BootstrapManifest>("elysium-mainnet-bootstrap.json");
const robinhoodMainnetNtt = loadJson<NttBootstrapManifest>("robinhood-mainnet-ntt-bootstrap.json");
const elysiumMainnetNtt = loadJson<NttBootstrapManifest>("elysium-mainnet-ntt-bootstrap.json");

/**
 * Chain settings per network. Public values only; secrets stay preserve().
 * Mainnet addresses come from .env.mainnet / deploy/*-mainnet-bootstrap.json.
 */
const networks = {
  testnet: {
    network: robinhoodTestnet.stage,
    chainId: String(robinhoodTestnet.chainId),
    webStage: robinhoodTestnet.stage,
    deploymentBlock: String(robinhoodTestnet.deploymentBlock),
    factory: robinhoodTestnet.core.factory,
    hook: robinhoodTestnet.core.hook,
    poolManager: robinhoodTestnet.v4.poolManager,
    positionManager: robinhoodTestnet.v4.positionManager,
    universalRouter: robinhoodTestnet.v4.universalRouter,
    permit2: robinhoodTestnet.v4.permit2,
    lpFee: String(robinhoodTestnet.configuration.lpFee),
    tickSpacing: String(robinhoodTestnet.configuration.tickSpacing),
    // True only after packages/contracts/test/fork/TopBlastUniversalRouterFork.t.sol passes
    // on this chain (passed on Robinhood testnet, 2026-12-04).
    postGraduationExecutable: "true",
    // Testnet and mainnet share one Supabase database; each network owns one schema.
    databaseSchema: "public",
  },
  mainnet: {
    network: robinhoodMainnet.stage,
    chainId: String(robinhoodMainnet.chainId),
    webStage: robinhoodMainnet.stage,
    deploymentBlock: String(robinhoodMainnet.deploymentBlock),
    factory: robinhoodMainnet.core.factory,
    hook: robinhoodMainnet.core.hook,
    poolManager: robinhoodMainnet.v4.poolManager,
    positionManager: robinhoodMainnet.v4.positionManager,
    universalRouter: robinhoodMainnet.v4.universalRouter,
    permit2: robinhoodMainnet.v4.permit2,
    lpFee: String(robinhoodMainnet.configuration.lpFee),
    tickSpacing: String(robinhoodMainnet.configuration.tickSpacing),
    // Stays false until the Universal Router fork test passes against Robinhood mainnet.
    postGraduationExecutable: "false",
    databaseSchema: "mainnet",
  },
} as const;

/**
 * The Elysium indexer and keeper need two more Railway services, which the free plan cannot
 * provision. Until the workspace is upgraded, only Robinhood mainnet is indexed and graduated;
 * the backend still serves Elysium (99901) launches and quotes. Set true after upgrading.
 */
const elysiumWorkersEnabled = false;

/**
 * Railway environment -> network. `production` (renamed from `testnet-production`, whose services
 * were moved from Robinhood testnet to mainnet) serves Robinhood mainnet (4663) as the primary
 * chain plus Elysium mainnet (99901). Only one environment may point at mainnet, otherwise two
 * keepers would race with the same wallet. A testnet environment would map to "testnet" here.
 */
const environmentNetworks: Record<string, keyof typeof networks> = {
  production: "mainnet",
};

export default defineRailway((ctx) => {
  const environmentName = Object.keys(environmentNetworks).find((name) => ctx.isEnvironment(name));
  if (!environmentName) {
    throw new Error(
      `No Topblast network is configured for Railway environment ${ctx.environment ?? "(unknown)"}`,
    );
  }
  const networkKey = environmentNetworks[environmentName];
  if (!networkKey) {
    throw new Error(`No Topblast network is configured for Railway environment ${environmentName}`);
  }
  const net = networks[networkKey];
  const mainnet = networkKey === "mainnet";
  const backend = service("@topblast/backend", {
    source,
    build: {
      builder: "RAILPACK",
      buildCommand: "npm run typecheck --workspace @topblast/backend",
      watchPatterns: [
        "/apps/backend/**",
        "/packages/shared/**",
        "/packages/contracts/abi/**",
        "/package.json",
        "/package-lock.json",
        "/tsconfig.base.json",
        "/.railway/railway.ts",
      ],
    },
    deploy: {
      startCommand: "npm run start --workspace @topblast/backend",
      healthcheckPath: "/v1/health",
      healthcheckTimeout: 120,
      restartPolicyType: "ON_FAILURE",
      restartPolicyMaxRetries: 5,
      overlapSeconds: 30,
      drainingSeconds: 10,
    },
    env: {
      NODE_ENV: "production",
      DATABASE_URL: preserve(),
      DATABASE_SCHEMA: net.databaseSchema,
      DATABASE_POOL_MAX: "10",
      DATABASE_SSL: "true",
      TOPBLAST_NETWORK: net.network,
      TOPBLAST_CHAIN_ID: net.chainId,
      TOPBLAST_RPC_URL: preserve(),
      ...(mainnet ? { TOPBLAST_RPC_FALLBACK_URL: preserve() } : {}),
      TOPBLAST_WEB_URL: preserve(),
      PINATA_JWT: preserve(),
      X_OAUTH_ENABLED: preserve(),
      X_CLIENT_ID: preserve(),
      X_CLIENT_SECRET: preserve(),
      X_REDIRECT_URI: preserve(),
      TOPBLAST_ATTESTER_PRIVATE_KEY: preserve(),
      TOPBLAST_IDENTITY_REGISTRY_ADDRESS: preserve(),
      TOPBLAST_HOOK_ADDRESS: net.hook,
      TOPBLAST_V4_POOL_MANAGER: net.poolManager,
      TOPBLAST_V4_POSITION_MANAGER: net.positionManager,
      TOPBLAST_V4_UNIVERSAL_ROUTER: net.universalRouter,
      TOPBLAST_V4_PERMIT2: net.permit2,
      TOPBLAST_V4_LP_FEE: net.lpFee,
      TOPBLAST_V4_TICK_SPACING: net.tickSpacing,
      TOPBLAST_POST_GRADUATION_EXECUTABLE: net.postGraduationExecutable,
      ...(mainnet
        ? (() => {
            const id = String(elysiumMainnet.chainId);
            return {
              TOPBLAST_ADDITIONAL_CHAIN_IDS: id,
              [`TOPBLAST_RPC_URL_${id}`]: preserve(),
              [`TOPBLAST_ATTESTER_PRIVATE_KEY_${id}`]: preserve(),
              [`TOPBLAST_IDENTITY_REGISTRY_ADDRESS_${id}`]: elysiumMainnet.core.identityRegistry,
              [`TOPBLAST_HOOK_ADDRESS_${id}`]: elysiumMainnet.core.hook,
              [`TOPBLAST_V4_POOL_MANAGER_${id}`]: elysiumMainnet.v4.poolManager,
              [`TOPBLAST_V4_POSITION_MANAGER_${id}`]: elysiumMainnet.v4.positionManager,
              [`TOPBLAST_V4_UNIVERSAL_ROUTER_${id}`]: elysiumMainnet.v4.universalRouter,
              [`TOPBLAST_V4_PERMIT2_${id}`]: elysiumMainnet.v4.permit2,
              [`TOPBLAST_V4_LP_FEE_${id}`]: String(elysiumMainnet.configuration.lpFee),
              [`TOPBLAST_V4_TICK_SPACING_${id}`]: String(elysiumMainnet.configuration.tickSpacing),
              // Passed TopBlastMainnetUniversalRouterForkTest against Elysium mainnet (99901).
              [`TOPBLAST_POST_GRADUATION_EXECUTABLE_${id}`]: "true",
              TOPBLAST_NTT_MODE_ENABLED: preserve(),
              TOPBLAST_NTT_HOOK_ADDRESS: robinhoodMainnetNtt.ntt.hook,
              [`TOPBLAST_NTT_HOOK_ADDRESS_${id}`]: elysiumMainnetNtt.ntt.hook,
            };
          })()
        : {}),
    },
  });

  const gateway = service("@topblast/gateway", {
    source,
    build: {
      builder: "RAILPACK",
      buildCommand: "npm run typecheck --workspace @topblast/gateway",
      watchPatterns: [
        "/apps/gateway/**",
        "/package.json",
        "/package-lock.json",
        "/.railway/railway.ts",
      ],
    },
    deploy: {
      startCommand: "npm run start --workspace @topblast/gateway",
      healthcheckPath: "/v1/health",
      healthcheckTimeout: 120,
      restartPolicyType: "ON_FAILURE",
      restartPolicyMaxRetries: 5,
      overlapSeconds: 30,
      drainingSeconds: 10,
    },
    env: {
      NODE_ENV: "production",
      BACKEND_API_URL: preserve(),
      ALLOWED_ORIGINS: preserve(),
      GATEWAY_TIMEOUT_MS: "10000",
    },
  });

  const web = service("@topblast/web", {
    source,
    build: {
      builder: "RAILPACK",
      buildCommand: "npm run build --workspace @topblast/web",
      watchPatterns: [
        "/apps/web/**",
        "/package.json",
        "/package-lock.json",
        "/tsconfig.base.json",
        "/.railway/railway.ts",
      ],
    },
    deploy: {
      startCommand: "npm run start --workspace @topblast/web -- --hostname 0.0.0.0 --port $PORT",
      healthcheckPath: "/",
      healthcheckTimeout: 120,
      restartPolicyType: "ON_FAILURE",
      restartPolicyMaxRetries: 3,
      overlapSeconds: 30,
      drainingSeconds: 10,
    },
    env: {
      NODE_ENV: "production",
      NEXT_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_TOPBLAST_STAGE: net.webStage,
      NEXT_PUBLIC_TOPBLAST_API_URL: preserve(),
      NEXT_PUBLIC_TOPBLAST_X_URL: preserve(),
      WALLETCONNECT_PROJECT_ID: preserve(),
      IPFS_GATEWAY_URL: preserve(),
    },
  });

  const indexerBuild = {
    builder: "RAILPACK" as const,
    buildCommand: "npm run typecheck --workspace @topblast/indexer",
    watchPatterns: [
      "/apps/indexer/**",
      "/packages/contracts/abi/**",
      "/package.json",
      "/package-lock.json",
      "/tsconfig.base.json",
      "/.railway/railway.ts",
    ],
  };
  const indexerDeploy = {
    startCommand: "npm run start --workspace @topblast/indexer",
    restartPolicyType: "ON_FAILURE" as const,
    restartPolicyMaxRetries: 10,
    drainingSeconds: 10,
  };
  const indexer = service("@topblast/indexer", {
    source,
    build: indexerBuild,
    deploy: indexerDeploy,
    env: {
      NODE_ENV: "production",
      DATABASE_URL: preserve(),
      DATABASE_SCHEMA: net.databaseSchema,
      INDEXER_DATABASE_POOL_MAX: "5",
      TOPBLAST_NETWORK: net.network,
      TOPBLAST_CHAIN_ID: net.chainId,
      TOPBLAST_RPC_URL: preserve(),
      ...(mainnet ? { TOPBLAST_RPC_FALLBACK_URL: preserve() } : {}),
      TOPBLAST_FACTORY_ADDRESS: net.factory,
      TOPBLAST_IDENTITY_REGISTRY_ADDRESS: preserve(),
      // Testnet falls back to a built-in start block; every other chain must set it.
      ...(mainnet ? { TOPBLAST_DEPLOYMENT_BLOCK: net.deploymentBlock } : {}),
      // Post-graduation swaps: PoolManager Swap events of graduated Topblast pools.
      TOPBLAST_HOOK_ADDRESS: net.hook,
      TOPBLAST_V4_POOL_MANAGER: net.poolManager,
      TOPBLAST_V4_LP_FEE: net.lpFee,
      TOPBLAST_V4_TICK_SPACING: net.tickSpacing,
      ...(mainnet
        ? {
            TOPBLAST_NTT_FACTORY_ADDRESS: robinhoodMainnetNtt.ntt.factory,
            TOPBLAST_NTT_TOKEN_DEPLOYER_ADDRESS: robinhoodMainnetNtt.ntt.tokenDeployer,
            TOPBLAST_NTT_HOOK_ADDRESS: robinhoodMainnetNtt.ntt.hook,
          }
        : {}),
    },
  });

  const keeperBuild = {
    builder: "RAILPACK" as const,
    buildCommand: "npm run typecheck --workspace @topblast/keeper",
    watchPatterns: [
      "/apps/keeper/**",
      "/package.json",
      "/package-lock.json",
      "/tsconfig.base.json",
      "/.railway/railway.ts",
    ],
  };
  const keeperDeploy = {
    startCommand: "npm run start --workspace @topblast/keeper",
    restartPolicyType: "ON_FAILURE" as const,
    restartPolicyMaxRetries: 3,
  };
  const keeper = service("@topblast/keeper", {
    source,
    build: keeperBuild,
    deploy: keeperDeploy,
    env: {
      NODE_ENV: "production",
      TOPBLAST_NETWORK: net.network,
      TOPBLAST_CHAIN_ID: net.chainId,
      TOPBLAST_GRADUATION_KEEPER_ENABLED: mainnet ? "true" : preserve(),
      TOPBLAST_GRADUATION_KEEPER_INTERVAL_SECONDS: "15",
      TOPBLAST_RPC_URL: preserve(),
      ...(mainnet ? { TOPBLAST_RPC_FALLBACK_URL: preserve() } : {}),
      DATABASE_URL: preserve(),
      DATABASE_SCHEMA: net.databaseSchema,
      TOPBLAST_KEEPER_PRIVATE_KEY: preserve(),
      KEEPER_DATABASE_POOL_MAX: "3",
      KEEPER_GAS_BUFFER_BPS: "2000",
      KEEPER_BATCH_SIZE: "10",
      KEEPER_MAX_ATTEMPTS: "8",
      KEEPER_RETRY_INITIAL_MS: "5000",
      KEEPER_RETRY_MAXIMUM_MS: "300000",
    },
  });

  const indexerElysium = service("@topblast/indexer-elysium", {
    source,
    build: indexerBuild,
    deploy: indexerDeploy,
    env: {
      NODE_ENV: "production",
      DATABASE_URL: preserve(),
      DATABASE_SCHEMA: net.databaseSchema,
      INDEXER_DATABASE_POOL_MAX: "5",
      TOPBLAST_NETWORK: elysiumMainnet.stage,
      TOPBLAST_CHAIN_ID: String(elysiumMainnet.chainId),
      TOPBLAST_RPC_URL: preserve(),
      TOPBLAST_FACTORY_ADDRESS: elysiumMainnet.core.factory,
      TOPBLAST_IDENTITY_REGISTRY_ADDRESS: elysiumMainnet.core.identityRegistry,
      TOPBLAST_DEPLOYMENT_BLOCK: String(elysiumMainnet.deploymentBlock),
      TOPBLAST_HOOK_ADDRESS: elysiumMainnet.core.hook,
      TOPBLAST_V4_POOL_MANAGER: elysiumMainnet.v4.poolManager,
      TOPBLAST_V4_LP_FEE: String(elysiumMainnet.configuration.lpFee),
      TOPBLAST_V4_TICK_SPACING: String(elysiumMainnet.configuration.tickSpacing),
      TOPBLAST_NTT_FACTORY_ADDRESS: elysiumMainnetNtt.ntt.factory,
      TOPBLAST_NTT_TOKEN_DEPLOYER_ADDRESS: elysiumMainnetNtt.ntt.tokenDeployer,
      TOPBLAST_NTT_HOOK_ADDRESS: elysiumMainnetNtt.ntt.hook,
    },
  });

  const keeperElysium = service("@topblast/keeper-elysium", {
    source,
    build: keeperBuild,
    deploy: keeperDeploy,
    env: {
      NODE_ENV: "production",
      TOPBLAST_NETWORK: elysiumMainnet.stage,
      TOPBLAST_CHAIN_ID: String(elysiumMainnet.chainId),
      TOPBLAST_GRADUATION_KEEPER_ENABLED: preserve(),
      TOPBLAST_GRADUATION_KEEPER_INTERVAL_SECONDS: "15",
      TOPBLAST_RPC_URL: preserve(),
      DATABASE_URL: preserve(),
      DATABASE_SCHEMA: net.databaseSchema,
      TOPBLAST_KEEPER_PRIVATE_KEY: preserve(),
      KEEPER_DATABASE_POOL_MAX: "3",
      KEEPER_GAS_BUFFER_BPS: "2000",
      KEEPER_BATCH_SIZE: "10",
      KEEPER_MAX_ATTEMPTS: "8",
      KEEPER_RETRY_INITIAL_MS: "5000",
      KEEPER_RETRY_MAXIMUM_MS: "300000",
    },
  });

  const nttKeeper = service("@topblast/ntt-keeper", {
    source,
    build: keeperBuild,
    deploy: {
      startCommand: "npm run start:ntt --workspace @topblast/keeper",
      restartPolicyType: "ON_FAILURE" as const,
      restartPolicyMaxRetries: 3,
    },
    env: {
      NODE_ENV: "production",
      TOPBLAST_NTT_KEEPER_ENABLED: preserve(),
      TOPBLAST_NTT_RATE_LIMIT_BPS: preserve(),
      TOPBLAST_NTT_PILOT_ALLOW_EOA_OWNER: preserve(),
      TOPBLAST_NTT_KEEPER_PRIVATE_KEY: preserve(),
      TOPBLAST_NTT_OWNER_ADDRESS: preserve(),
      [`TOPBLAST_NTT_OWNER_ADDRESS_${elysiumMainnet.chainId}`]: preserve(),
      TOPBLAST_NTT_PAUSER_ADDRESS: preserve(),
      [`TOPBLAST_NTT_PAUSER_ADDRESS_${elysiumMainnet.chainId}`]: preserve(),
      TOPBLAST_NTT_PAUSER_PRIVATE_KEY: preserve(),
      [`TOPBLAST_NTT_PAUSER_PRIVATE_KEY_${elysiumMainnet.chainId}`]: preserve(),
      TOPBLAST_NTT_TOKEN_DEPLOYER_ADDRESS: robinhoodMainnetNtt.ntt.tokenDeployer,
      TOPBLAST_RPC_URL: preserve(),
      [`TOPBLAST_RPC_URL_${elysiumMainnet.chainId}`]: preserve(),
      DATABASE_URL: preserve(),
      DATABASE_SCHEMA: net.databaseSchema,
    },
  });

  return project("zonal-courtesy", {
    environments: Object.keys(environmentNetworks),
    resources: [
      group("Topblast application", [
        web,
        gateway,
        backend,
        indexer,
        keeper,
        ...(mainnet && elysiumWorkersEnabled ? [indexerElysium, keeperElysium, nttKeeper] : []),
      ]),
    ],
  });
});
