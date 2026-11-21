# Deployment

Environment manifests and infrastructure definitions will live here after their schemas and security boundaries are approved.

Do not store credentials, private keys, full environment dumps, or generated deployment broadcasts in this directory.

## Robinhood Testnet Bootstrap

The testnet bootstrap deploys and activates the complete launch and graduation contract path on
chain ID `46630`. It keeps ownership with the temporary deployer so onchain product testing can
start before the final Safe and timelock handoff. It is not a production-ready ownership state.

The two stage files preserve separate wallet roles for deployer, upgrade administration, Safe,
treasury, keeper, buyback, and identity attestation. Safe signer fields contain public addresses
only. Never collect multiple Safe signer private keys in either environment file.

1. Fill the root `.env.testnet` file. Topblast keeps `.env.testnet` and `.env.mainnet` as explicit
   local operational files; neither file may be copied into evidence, logs, containers, or source
   archives.
2. Fill a funded disposable deployer key, a trusted RPC URL, treasury, and buyback operator. The
   verified public v4 testnet addresses are already provided in the template.
3. Run the root preflight command. The runner reads `.env.testnet` without sourcing shell code,
   checks file permission and required values, and never places the private key in command-line
   arguments.
4. Run the broadcast command only after the
   simulation reports chain ID `46630`, non-empty v4 bytecode, complete wiring, and expected cost.

```sh
npm run deploy:testnet:check
npm run deploy:testnet
```

Run both commands from the workspace root. Foundry broadcast output is operational evidence and
must remain outside source control. Record only public addresses, transaction hashes, deployment
block, chain ID, and verification results in the reviewed testnet manifest.

The public Robinhood testnet RPC currently presents an expired TLS certificate as observed on
2026-11-21. Do not bypass TLS verification for deployment; use a trusted provider endpoint.
