import { readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const workspaceRoot = process.cwd();
const ignoredDirectoryNames = new Set(["node_modules"]);
const forbiddenDirectoryNames = new Set([
  ".git",
  ".next",
  ".open-next",
  "artifacts",
  "broadcast",
  "cache",
  "coverage",
  "dist",
  "out",
]);
const forbiddenFileNames = new Set([".DS_Store"]);
const forbiddenFileExtensions = new Set([".bak", ".dump", ".sqlite", ".sqlite3"]);
const permittedLocalEnvironmentFiles = new Set([".env.testnet", ".env.mainnet"]);

function isForbiddenEnvironmentFile(fileName) {
  return (
    fileName.startsWith(".env") &&
    fileName !== ".env.example" &&
    !permittedLocalEnvironmentFiles.has(fileName)
  );
}

async function scanDirectory(absoluteDirectory) {
  const entries = await readdir(absoluteDirectory, { withFileTypes: true });
  const findings = [];

  for (const entry of entries) {
    if (ignoredDirectoryNames.has(entry.name)) {
      continue;
    }

    const absolutePath = path.join(absoluteDirectory, entry.name);
    const relativePath = path.relative(workspaceRoot, absolutePath);

    if (entry.isDirectory()) {
      if (forbiddenDirectoryNames.has(entry.name)) {
        findings.push(`${relativePath}: generated or repository metadata directory`);
        continue;
      }

      findings.push(...(await scanDirectory(absolutePath)));
      continue;
    }

    if (!entry.isFile()) {
      findings.push(`${relativePath}: unsupported filesystem entry`);
      continue;
    }

    if (forbiddenFileNames.has(entry.name)) {
      findings.push(`${relativePath}: operating-system metadata file`);
    }

    if (forbiddenFileExtensions.has(path.extname(entry.name))) {
      findings.push(`${relativePath}: database or backup artifact`);
    }

    if (isForbiddenEnvironmentFile(entry.name)) {
      findings.push(`${relativePath}: environment file must not be stored in the workspace`);
    }
  }

  return findings;
}

async function main() {
  const findings = await scanDirectory(workspaceRoot);

  if (findings.length > 0) {
    console.error(findings.join("\n"));
    process.exitCode = 1;
    return;
  }

  console.log("Workspace provenance check passed.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
