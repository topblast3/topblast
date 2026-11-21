# Topblast Railway Deployment

Topblast uses Railway Infrastructure as Code from `.railway/railway.ts`. The project source is the
`main` branch of `topblast3/topblast`. GitHub pushes automatically build only the services whose
watch patterns match the changed files.

Never paste `.env.testnet` or `.env.mainnet` into a repository, build log, support ticket, or shared
Railway variable set.

## Managed resources

| Resource            | Exposure                | Current readiness                     |
| ------------------- | ----------------------- | ------------------------------------- |
| `topblast-web`      | Public domain           | Ready for a testnet build             |
| `topblast-gateway`  | Public domain           | Ready after shared URLs exist         |
| `topblast-backend`  | Railway private network | Ready after RPC configuration exists  |
| `topblast-postgres` | Railway private network | Provisioned by Infrastructure as Code |
| Indexer             | Private worker          | Pending PostgreSQL event adapter      |
| Keeper              | Private worker          | Pending transaction adapter           |

The indexer and keeper remain intentionally absent instead of advertising a false healthy state.
They will be added after their live testnet adapters pass verification.

## Initial Railway setup

1. Install or update Railway CLI to version `5.42.1` or newer.
2. Create an empty Railway project and a `testnet` environment.
3. Connect Railway to GitHub and grant access to `topblast3/topblast`.
4. Link the local project with `railway link`.
5. Add these shared variables to the `testnet` environment:
   - `TOPBLAST_RPC_URL`: the private Robinhood testnet RPC URL.
   - `TOPBLAST_ALLOWED_ORIGINS`: the final web origin, including `https://`.
   - `NEXT_PUBLIC_TOPBLAST_API_URL`: the final gateway origin, including `https://`.
6. Run `npm run railway:plan` and review every proposed resource and variable reference.
7. Apply the reviewed plan with `railway config apply`.
8. Generate Railway public domains for `topblast-web` and `topblast-gateway`.
9. Update the two shared origin variables with those generated domains.
10. Enable **Wait for CI** for each GitHub-connected service.

Generated Railway service domains are not declared in Infrastructure as Code. Railway manages them
after they are created in the dashboard.

## Continuous deployment

The three application services use the same GitHub source and protected `main` branch. A new commit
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
- The future indexer receives PostgreSQL, read-only RPC, deployment block, and public addresses.
- The future keeper receives its dedicated signer only after transaction and alert gates pass.

## Health checks

- Web: `/`
- Gateway: `/v1/health`
- Backend: `/v1/health`

Run `npm run check:push` before every push. A healthy Railway deployment does not replace the
onchain verifier or testnet release gate.
