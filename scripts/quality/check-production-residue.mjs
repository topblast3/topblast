import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const workspaceRoot = process.cwd();
const productionRoots = ["apps", "packages", "scripts", "deploy", "supabase"];
const ignoredDirectoryNames = new Set(["node_modules", "dist", "coverage", "cache", "out"]);

// Split signatures keep the scanner from matching its own source.
const forbiddenSignatures = [["squ", "eez"].join(""), ["@squ", "eez"].join("")];

async function readDirectoryIfPresent(absoluteDirectory) {
  try {
    return await readdir(absoluteDirectory, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return [];
    }

    throw error;
  }
}

async function collectFiles(absoluteDirectory) {
  const entries = await readDirectoryIfPresent(absoluteDirectory);

  const files = [];

  for (const entry of entries) {
    if (entry.isDirectory() && ignoredDirectoryNames.has(entry.name)) {
      continue;
    }

    const absolutePath = path.join(absoluteDirectory, entry.name);

    if (entry.isDirectory()) {
      files.push(...(await collectFiles(absolutePath)));
      continue;
    }

    if (entry.isFile()) {
      files.push(absolutePath);
    }
  }

  return files;
}

function findSignature(source) {
  const normalizedSource = source.toLowerCase();

  return forbiddenSignatures.find((signature) => normalizedSource.includes(signature));
}

async function scanFile(absolutePath) {
  const relativePath = path.relative(workspaceRoot, absolutePath);
  const pathMatch = findSignature(relativePath);

  if (pathMatch) {
    return `${relativePath}: forbidden signature in path`;
  }

  const source = await readFile(absolutePath, "utf8").catch(() => null);

  if (source === null) {
    return null;
  }

  const contentMatch = findSignature(source);

  return contentMatch ? `${relativePath}: forbidden signature in content` : null;
}

async function main() {
  const nestedFiles = await Promise.all(
    productionRoots.map((root) => collectFiles(path.join(workspaceRoot, root))),
  );
  const files = nestedFiles.flat();
  const findings = (await Promise.all(files.map(scanFile))).filter(Boolean);

  if (findings.length > 0) {
    console.error(findings.join("\n"));
    process.exitCode = 1;
    return;
  }

  console.log(`Production residue scan passed (${files.length} files scanned).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
