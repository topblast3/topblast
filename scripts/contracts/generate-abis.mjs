import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = resolve(scriptDirectory, "../..");
const artifactRoot = "/tmp/topblast-foundry/out";
const outputRoot = join(workspaceRoot, "packages/contracts/abi");

const contracts = [
  "TopBlastChainConfig",
  "TopBlastCurve",
  "TopBlastCurveDeployer",
  "TopBlastFeeVault",
  "TopBlastHook",
  "TopBlastIdentityRegistry",
  "TopBlastLaunchFactory",
  "TopBlastProtectionPolicyRegistry",
  "TopBlastQuoteRegistry",
  "TopBlastSwapRouter",
  "TopBlastToken",
  "TopBlastTokenDeployer",
  "TopBlastV4GraduationAdapter",
];

await mkdir(outputRoot, { recursive: true });

const manifest = {};
for (const contractName of contracts) {
  const artifactPath = join(artifactRoot, `${contractName}.sol`, `${contractName}.json`);
  const artifact = JSON.parse(await readFile(artifactPath, "utf8"));
  assertTopblastArtifact(contractName, artifact);

  const outputName = `${contractName}.json`;
  await writeJson(join(outputRoot, outputName), artifact.abi);
  manifest[contractName] = `./${outputName}`;
}

await writeJson(join(outputRoot, "manifest.json"), {
  schemaVersion: 1,
  contracts: manifest,
});

function assertTopblastArtifact(contractName, artifact) {
  if (!Array.isArray(artifact.abi) || artifact.abi.length === 0) {
    throw new Error(`${contractName} artifact does not contain a public ABI`);
  }
  if (artifact.metadata?.settings?.compilationTarget === undefined) {
    throw new Error(`${contractName} artifact is missing its compilation target`);
  }
  const sources = Object.keys(artifact.metadata.settings.compilationTarget);
  if (sources.length !== 1 || sources[0] !== `src/${contractName}.sol`) {
    throw new Error(`${contractName} artifact did not originate from the expected source`);
  }
}

async function writeJson(path, value) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}
