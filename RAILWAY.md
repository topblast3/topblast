# Topblast Railway Deployment

This runbook describes the clean Robinhood testnet deployment. Never paste `.env.testnet` or
`.env.mainnet` into a repository, build log, support ticket, or shared Railway variable set.

Each service connects to the same GitHub repository and automatically deploys new commits from the
selected release branch. Keep the Railway service root directory at `/` because this npm workspace
shares root dependencies and packages. Set each service's absolute config path to
`/railway/<service>.json`.

The JSON config files remain supported for the initial deployment but Railway has announced their
deprecation on 2026-12-01. Migrate this project to Railway Infrastructure as Code before that date;
the GitHub `owner/repository` source will be added after the repository URL is confirmed.

## Service layout

Create separate Railway services from the same repository:

| Service | Config path                 | Public domain | Current readiness                              |
| ------- | --------------------------- | ------------- | ---------------------------------------------- |
| Web     | `railway/web.json`          | Yes           | Ready for a testnet build                      |
| Gateway | `railway/gateway.json`      | Yes           | Ready after the backend private URL exists     |
| Backend | `railway/backend.json`      | Private       | Ready after PostgreSQL and RPC variables exist |
| Indexer | Pending worker runtime      | No            | Do not deploy yet                              |
| Keeper  | Pending transaction runtime | No            | Do not deploy yet                              |

The indexer and keeper remain intentionally blocked instead of advertising a false healthy state.
Their Railway configs will be added only after their PostgreSQL and Robinhood transaction adapters
pass live testnet validation.

## Recommended order

1. Provision a new PostgreSQL service for Topblast testnet.
2. Apply the Topblast migrations from an authorized local or controlled migration job.
3. Create the backend and select `railway/backend.json` as its config-as-code path.
4. Set the backend variables from `railway/testnet.variables.example`.
5. Create the gateway, point `BACKEND_API_URL` to the backend private Railway URL, and select
   `railway/gateway.json`.
6. Add a public gateway domain and set `ALLOWED_ORIGINS` to the final web origin.
7. Create the web service, set its public API URL to the gateway domain before building, and select
   `railway/web.json`.
8. Redeploy the gateway after the final web domain is known.

## GitHub continuous deployment

For each service:

1. Connect the same Topblast GitHub repository.
2. Select the release branch; use a protected testnet branch until the release gate passes.
3. Enable GitHub autodeploy.
4. Enable **Wait for CI** so Railway deploys only after the GitHub checks pass.
5. Keep the root directory at `/`.
6. Select the absolute config path for that service, such as `/railway/web.json`.

Watch patterns are service-specific. Shared package or lockfile changes redeploy only the services
that depend on them. An empty commit does not trigger a deployment when watch patterns are active.

## Variable boundaries

- Web receives only `NEXT_PUBLIC_*` values. It never receives database credentials, RPC secrets,
  private keys, storage JWTs, or OAuth secrets.
- Gateway receives the private backend URL and allowed public origins only.
- Backend receives PostgreSQL, RPC, and public deployed contract addresses. It does not need a
  deployer or keeper private key.
- Indexer will receive PostgreSQL, read-only RPC, deployment block, and public contract addresses.
- Keeper will receive its dedicated signer key only after its transaction adapter and low-balance
  alert pass the testnet gate.

## Health checks

- Web: `/`
- Gateway: `/v1/health`
- Backend: `/v1/health`

Run `npm run check:push` before every deployment. A healthy Railway deployment does not replace the
onchain verifier or the testnet release gate.
