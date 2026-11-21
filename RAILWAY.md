# Topblast Railway Deployment

Topblast uses Railway Infrastructure as Code from `.railway/railway.ts`. The project source is the
`main` branch of `topblast3/topblast`. GitHub pushes automatically build only the services whose
watch patterns match the changed files.

Never paste `.env.testnet` or `.env.mainnet` into a repository, build log, support ticket, or shared
Railway variable set.

## Managed resources

| Resource            | Exposure                | Current readiness                     |
| ------------------- | ----------------------- | ------------------------------------- |
| `@topblast/web`     | Public domain           | Live on testnet                       |
| `@topblast/gateway` | Public domain           | Live on testnet                       |
| `@topblast/backend` | Railway private network | Live on testnet                       |
| PostgreSQL          | Managed external URL    | Live with clean Topblast migrations   |
| `@topblast/indexer` | Private worker          | Live and following finalized blocks   |
| `@topblast/keeper`  | Private worker          | Disabled until its signer gate passes |

The keeper remains intentionally disabled instead of advertising a false healthy state. It will be
enabled only after its live transaction adapter and signer controls pass verification.

## Initial Railway setup

1. Install or update Railway CLI to version `5.42.1` or newer.
2. Create an empty Railway project and a `testnet` environment.
3. Connect Railway to GitHub and grant access to `topblast3/topblast`.
4. Link the local project with `railway link`.
5. Add these shared variables to the `testnet` environment:
   - `TOPBLAST_RPC_URL`: the private Robinhood testnet RPC URL.
   - `TOPBLAST_ALLOWED_ORIGINS`: the final web origin, including `https://`.
   - `NEXT_PUBLIC_TOPBLAST_API_URL`: the final gateway origin, including `https://`.
   - `TOPBLAST_WEB_URL`: the final web origin used to validate OAuth return URLs.
   - `PINATA_JWT`: a dedicated testnet metadata-pinning credential.
   - `X_CLIENT_ID` and `X_CLIENT_SECRET`: credentials for the Topblast X application.
   - `X_REDIRECT_URI`: the exact public gateway callback ending in `/v1/auth/x/callback`.
6. Run `npm run railway:plan` and review every proposed resource and variable reference.
7. Apply the reviewed plan with `railway config apply`.
8. Generate Railway public domains for `topblast-web` and `topblast-gateway`.
9. Update the two shared origin variables with those generated domains.
10. Enable **Wait for CI** for each GitHub-connected service.

Generated Railway service domains are not declared in Infrastructure as Code. Railway manages them
after they are created in the dashboard.

## Continuous deployment

The application services use the same GitHub source and protected `main` branch. A new commit
triggers the matching service build. Health checks must pass before the new deployment replaces the
previous deployment.

- Web watches its application, root lockfile, shared TypeScript configuration, and Railway graph.
- Gateway watches its application, root lockfile, and Railway graph.
- Backend also watches shared domain code and generated contract ABIs.
- An empty commit does not trigger a deployment while watch patterns are active.

## Variable boundaries

- Web receives only `NEXT_PUBLIC_*` configuration and never receives database credentials, RPC
  secrets, signer keys, storage JWTs, or OAuth secrets.
- Gateway receives the backend private Railway domain and allowed public origins.
- Backend receives PostgreSQL through a Railway resource reference, read-only RPC configuration,
  and public deployed contract addresses. It does not receive deployer or keeper keys.
- The indexer receives PostgreSQL, read-only RPC, deployment block, and public addresses.
- The keeper receives its dedicated signer only after transaction and alert gates pass.

## Health checks

- Web: `/`
- Gateway: `/v1/health`
- Backend: `/v1/health`

Run `npm run check:push` before every push. A healthy Railway deployment does not replace the
onchain verifier or testnet release gate.
