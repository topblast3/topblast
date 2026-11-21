import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const workspaceRoot = process.cwd();
const sourceRoots = ["apps", "packages"];
const sourceExtensions = new Set([".js", ".jsx", ".mjs", ".ts", ".tsx"]);
const importPattern = /(?:from\s+|import\s*\(|require\s*\()\s*["']([^"']+)["']/gu;

async function collectSourceFiles(absoluteDirectory) {
  const entries = await readdir(absoluteDirectory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === "dist") {
      continue;
    }

    const absolutePath = path.join(absoluteDirectory, entry.name);

    if (entry.isDirectory()) {
      files.push(...(await collectSourceFiles(absolutePath)));
      continue;
    }

    if (entry.isFile() && sourceExtensions.has(path.extname(entry.name))) {
      files.push(absolutePath);
    }
  }

  return files;
}

function getApplicationName(relativePath) {
  const match = relativePath.match(/^apps\/([^/]+)\//u);
  return match?.[1] ?? null;
}

function validateImport(relativePath, importPath) {
  const applicationName = getApplicationName(relativePath);

  if (relativePath.startsWith("packages/shared/") && importPath.startsWith("@topblast/")) {
    return "shared package must not depend on another Topblast workspace";
  }

  if (applicationName && importPath.startsWith("@topblast/")) {
    const targetName = importPath.slice("@topblast/".length).split("/")[0];
    const isPublishedContractAbi = importPath.startsWith("@topblast/contracts/abi/");

    if (targetName !== "shared" && !isPublishedContractAbi) {
      return `application ${applicationName} must not import workspace ${targetName}`;
    }
  }

  if (relativePath.startsWith("packages/") && importPath.startsWith("../../apps/")) {
    return "packages must not import application source";
  }

  return null;
}

async function scanFile(absolutePath) {
  const relativePath = path.relative(workspaceRoot, absolutePath);
  const source = await readFile(absolutePath, "utf8");
  const findings = [];

  for (const match of source.matchAll(importPattern)) {
    const reason = validateImport(relativePath, match[1]);

    if (reason) {
      findings.push(`${relativePath}: ${reason}`);
    }
  }

  return findings;
}

async function main() {
  const nestedFiles = await Promise.all(
    sourceRoots.map((root) => collectSourceFiles(path.join(workspaceRoot, root))),
  );
  const files = nestedFiles.flat();
  const findings = (await Promise.all(files.map(scanFile))).flat();

  if (findings.length > 0) {
    console.error(findings.join("\n"));
    process.exitCode = 1;
    return;
  }

  console.log(`Import-boundary check passed (${files.length} source files scanned).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
