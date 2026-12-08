#!/usr/bin/env bash
# Builds the official Wormhole NTT EVM contracts (solc 0.8.19, production profile with via_ir)
# at a pinned commit and writes the ABI + creation bytecode the NTT keeper deploys:
#   apps/keeper/ntt-artifacts/{NttManager,WormholeTransceiver,ERC1967Proxy}.json
# Topblast compiles with solc 0.8.26, so NTT is built separately and only its output is kept.
set -euo pipefail

NTT_REPO="https://github.com/wormhole-foundation/native-token-transfers.git"
# main at 2026-10-29 ("chore: elysium support"): first commit with Elysium NTT-with-Executor.
NTT_COMMIT="5e56c0a0bfce0b3705cc2c1beaffca83dfec5341"

root="$(cd "$(dirname "$0")/../.." && pwd)"
out="$root/apps/keeper/ntt-artifacts"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

git -C "$work" init -q
git -C "$work" remote add origin "$NTT_REPO"
git -C "$work" fetch -q --depth 1 origin "$NTT_COMMIT"
git -C "$work" checkout -q FETCH_HEAD
git -C "$work" submodule update -q --init --recursive --depth 1

rm -rf "$work/evm/test" "$work/evm/script"
(cd "$work/evm" && FOUNDRY_PROFILE=prod forge build)

mkdir -p "$out"
extract() {
  local file="$1" name="$2"
  node -e '
    const fs = require("node:fs");
    const [src, dst, commit] = process.argv.slice(1);
    const a = JSON.parse(fs.readFileSync(src, "utf8"));
    fs.writeFileSync(dst, JSON.stringify({ source: "wormhole-foundation/native-token-transfers", commit, abi: a.abi, bytecode: a.bytecode.object }, null, 2) + "\n");
  ' "$work/evm/out/$file/$name.json" "$out/$name.json" "$NTT_COMMIT"
}
extract NttManager.sol NttManager
extract WormholeTransceiver.sol WormholeTransceiver
extract ERC1967Proxy.sol ERC1967Proxy
echo "NTT artifacts written to $out (commit $NTT_COMMIT)"
