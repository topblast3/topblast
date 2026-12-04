import { defineRailway, github, group, preserve, project, service } from "railway/iac";

const source = github("topblast3/topblast", { branch: "main" });

export default defineRailway(() => {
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
      DATABASE_POOL_MAX: "10",
      DATABASE_SSL: "true",
      TOPBLAST_NETWORK: "testnet",
      TOPBLAST_CHAIN_ID: "46630",
      TOPBLAST_RPC_URL: preserve(),
      TOPBLAST_WEB_URL: preserve(),
      PINATA_JWT: preserve(),
      X_OAUTH_ENABLED: preserve(),
      X_CLIENT_ID: preserve(),
      X_CLIENT_SECRET: preserve(),
      X_REDIRECT_URI: preserve(),
      TOPBLAST_ATTESTER_PRIVATE_KEY: preserve(),
      TOPBLAST_IDENTITY_REGISTRY_ADDRESS: preserve(),
      TOPBLAST_HOOK_ADDRESS: "0x83634A610c43151159574d94b00D4b4FB965A0CC",
      TOPBLAST_V4_POOL_MANAGER: "0x8366a39cC670B4001a1121B8F6A443A643e40951",
      TOPBLAST_V4_POSITION_MANAGER: "0x58daec3116aae6D93017bAAea7749052E8a04fA7",
      TOPBLAST_V4_UNIVERSAL_ROUTER: "0x8876789976DECBFCbBBe364623c63652db8c0904",
      TOPBLAST_V4_PERMIT2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
      TOPBLAST_V4_STATE_VIEW: "0xf3334192d15450cDD385C8b70e03F9A6bD9E673B",
      TOPBLAST_V4_QUOTER: "0x8dc178eFb8111bb0973Dd9D722EBeFF267c98F94",
      TOPBLAST_V4_LP_FEE: "0",
      TOPBLAST_V4_TICK_SPACING: "60",
      // True only after packages/contracts/test/fork/TopBlastUniversalRouterFork.t.sol passes
      // on this chain (passed on Robinhood testnet, 2026-12-04).
      TOPBLAST_POST_GRADUATION_EXECUTABLE: "true",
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
      NEXT_PUBLIC_TOPBLAST_STAGE: "testnet",
      NEXT_PUBLIC_TOPBLAST_API_URL: preserve(),
      NEXT_PUBLIC_TOPBLAST_X_URL: preserve(),
      WALLETCONNECT_PROJECT_ID: preserve(),
      IPFS_GATEWAY_URL: preserve(),
    },
  });

  const indexer = service("@topblast/indexer", {
    source,
    build: {
      builder: "RAILPACK",
      buildCommand: "npm run typecheck --workspace @topblast/indexer",
      watchPatterns: [
        "/apps/indexer/**",
        "/packages/contracts/abi/**",
        "/package.json",
        "/package-lock.json",
        "/tsconfig.base.json",
        "/.railway/railway.ts",
      ],
    },
    deploy: {
      startCommand: "npm run start --workspace @topblast/indexer",
      restartPolicyType: "ON_FAILURE",
      restartPolicyMaxRetries: 10,
      drainingSeconds: 10,
    },
    env: {
      NODE_ENV: "production",
      DATABASE_URL: preserve(),
      INDEXER_DATABASE_POOL_MAX: "5",
      TOPBLAST_NETWORK: "testnet",
      TOPBLAST_CHAIN_ID: "46630",
      TOPBLAST_RPC_URL: preserve(),
      TOPBLAST_FACTORY_ADDRESS: "0xDcED2F2C1cB310a8E076b9C829660103eDf0F908",
      TOPBLAST_IDENTITY_REGISTRY_ADDRESS: preserve(),
      // Post-graduation swaps: PoolManager Swap events of graduated Topblast pools.
      TOPBLAST_HOOK_ADDRESS: "0x83634A610c43151159574d94b00D4b4FB965A0CC",
      TOPBLAST_V4_POOL_MANAGER: "0x8366a39cC670B4001a1121B8F6A443A643e40951",
      TOPBLAST_V4_LP_FEE: "0",
      TOPBLAST_V4_TICK_SPACING: "60",
    },
  });

  const keeper = service("@topblast/keeper", {
    source,
    build: {
      builder: "RAILPACK",
      buildCommand: "npm run typecheck --workspace @topblast/keeper",
      watchPatterns: [
        "/apps/keeper/**",
        "/package.json",
        "/package-lock.json",
        "/tsconfig.base.json",
        "/.railway/railway.ts",
      ],
    },
    deploy: {
      startCommand: "npm run start --workspace @topblast/keeper",
      restartPolicyType: "ON_FAILURE",
      restartPolicyMaxRetries: 3,
    },
    env: {
      NODE_ENV: "production",
      TOPBLAST_NETWORK: "testnet",
      TOPBLAST_CHAIN_ID: "46630",
      TOPBLAST_GRADUATION_KEEPER_ENABLED: preserve(),
      TOPBLAST_GRADUATION_KEEPER_INTERVAL_SECONDS: "15",
      TOPBLAST_RPC_URL: preserve(),
      DATABASE_URL: preserve(),
      TOPBLAST_KEEPER_PRIVATE_KEY: preserve(),
      KEEPER_DATABASE_POOL_MAX: "3",
      KEEPER_GAS_BUFFER_BPS: "2000",
      KEEPER_BATCH_SIZE: "10",
      KEEPER_MAX_ATTEMPTS: "8",
      KEEPER_RETRY_INITIAL_MS: "5000",
      KEEPER_RETRY_MAXIMUM_MS: "300000",
    },
  });

  return project("zonal-courtesy", {
    environments: ["testnet-production"],
    resources: [group("Topblast application", [web, gateway, backend, indexer, keeper])],
  });
});
