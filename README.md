# Topblast

Topblast is a fixed-supply token launchpad being rebuilt cleanly for Robinhood Chain.

## Current status

The project is in workspace bootstrap. Robinhood Chain is the only active release target. Other chains remain deferred until the Robinhood production runbook has completed its soak period.

No deployment address, credential, or production readiness should be inferred from the current files.

## Workspace

```text
apps/
  backend/   HTTP API and external-service adapters
  gateway/   Public routing, CORS, and upstream health
  indexer/   On-chain event indexing and read models
  keeper/    Graduation and buyback operations
  web/       User-facing application
packages/
  contracts/ Solidity contracts, deployment scripts, and tests
  shared/    Stable cross-application domain contracts
scripts/
  quality/   Local quality and provenance checks
docs/        Decisions, specifications, roadmap, and evidence
```

## Local checks

After dependencies are installed from the package registry:

```bash
npm run format:check
npm run check
```

The workspace intentionally has no active Git workflow. Repository operations remain on hold until the project owner explicitly enables them.

## Engineering rules

- Read `docs/code-quality-standards.md` before adding production code.
- Keep business rules independent from HTTP, database, RPC, and UI frameworks.
- Validate every external input at its boundary.
- Do not add credentials, deployment secrets, database dumps, or reference-project artifacts.
- A task is complete only when its acceptance tests and evidence are available.

## License

Copyright is reserved until the project owner selects a license.
