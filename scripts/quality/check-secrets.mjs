import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const workspaceRoot = process.cwd();
const ignoredDirectoryNames = new Set(["node_modules"]);
const ignoredFileNames = new Set(["package-lock.json"]);
const ignoredLocalSecretFiles = new Set([".env.testnet", ".env.mainnet"]);
const textExtensions = new Set([
  ".env",
  ".js",
  ".json",
  ".mjs",
  ".sol",
  ".sql",
  ".ts",
  ".tsx",
  ".yaml",
  ".yml",
]);
const secretPatterns = [
  { label: "private key assignment", pattern: /PRIVATE_KEY\s*=\s*(?:0x)?[a-f\d]{64}/giu },
  { label: "mnemonic assignment", pattern: /(?:MNEMONIC|SEED_PHRASE)\s*=\s*[^\s#]{12,}/giu },
  {
    label: "generic secret assignment",
    pattern: /(?:API_KEY|CLIENT_SECRET|WEBHOOK_SECRET)\s*=\s*[^\s#]{16,}/giu,
  },
  { label: "PEM private key", pattern: /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/gu },
];

function isScannableFile(fileName) {
  if (ignoredLocalSecretFiles.has(fileName)) return false;
  return fileName === ".env.example" || textExtensions.has(path.extname(fileName));
}

async function collectFiles(absoluteDirectory) {
  const entries = await readdir(absoluteDirectory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.isDirectory() && ignoredDirectoryNames.has(entry.name)) {
      continue;
    }

    if (ignoredFileNames.has(entry.name)) {
      continue;
    }

    const absolutePath = path.join(absoluteDirectory, entry.name);

    if (entry.isDirectory()) {
      files.push(...(await collectFiles(absolutePath)));
      continue;
    }

    if (entry.isFile() && isScannableFile(entry.name)) {
      files.push(absolutePath);
    }
  }

  return files;
}

async function scanFile(absolutePath) {
  const source = await readFile(absolutePath, "utf8");
  const relativePath = path.relative(workspaceRoot, absolutePath);
  const findings = [];

  for (const { label, pattern } of secretPatterns) {
    if (pattern.test(source)) {
      findings.push(`${relativePath}: ${label}`);
    }

    pattern.lastIndex = 0;
  }

  return findings;
}

async function main() {
  const files = await collectFiles(workspaceRoot);
  const findings = (await Promise.all(files.map(scanFile))).flat();

  if (findings.length > 0) {
    console.error(findings.join("\n"));
    process.exitCode = 1;
    return;
  }

  console.log(`Secret scan passed (${files.length} files scanned).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
