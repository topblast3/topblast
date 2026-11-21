import { access, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const workspaceRoot = process.cwd();

const requiredFiles = [
  "README.md",
  "package.json",
  "tsconfig.base.json",
  "apps/backend/package.json",
  "apps/gateway/package.json",
  "apps/indexer/package.json",
  "apps/keeper/package.json",
  "apps/web/package.json",
  "deploy/README.md",
  "packages/contracts/package.json",
  "packages/shared/package.json",
  "supabase/README.md",
];

const expectedPackageNames = new Map([
  ["apps/backend/package.json", "@topblast/backend"],
  ["apps/gateway/package.json", "@topblast/gateway"],
  ["apps/indexer/package.json", "@topblast/indexer"],
  ["apps/keeper/package.json", "@topblast/keeper"],
  ["apps/web/package.json", "@topblast/web"],
  ["packages/contracts/package.json", "@topblast/contracts"],
  ["packages/shared/package.json", "@topblast/shared"],
]);

async function assertFileExists(relativePath) {
  await access(path.join(workspaceRoot, relativePath));
}

async function readJson(relativePath) {
  const absolutePath = path.join(workspaceRoot, relativePath);
  const source = await readFile(absolutePath, "utf8");

  return JSON.parse(source);
}

async function validateWorkspaceFiles() {
  await Promise.all(requiredFiles.map(assertFileExists));
}

async function validatePackageNames() {
  for (const [relativePath, expectedName] of expectedPackageNames) {
    const packageJson = await readJson(relativePath);

    if (packageJson.name !== expectedName) {
      throw new Error(`${relativePath} must use package name ${expectedName}`);
    }

    if (packageJson.private !== true) {
      throw new Error(`${relativePath} must remain private during bootstrap`);
    }
  }
}

async function main() {
  await validateWorkspaceFiles();
  await validatePackageNames();

  console.log(`Workspace structure is valid (${requiredFiles.length} required files).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
