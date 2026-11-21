import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const requiredIgnoreRules = [
  ".env*",
  "!.env.example",
  "/docs/",
  "**/.next/",
  "**/node_modules/",
  "**/out/",
  "**/broadcast/",
  "**/cache/",
];
const excludedDirectories = new Set([
  ".git",
  ".next",
  ".open-next",
  "broadcast",
  "cache",
  "coverage",
  "dist",
  "docs",
  "node_modules",
  "out",
]);
const excludedFiles = new Set([".env.testnet", ".env.mainnet", "package-lock.json"]);
const localSecretFiles = [".env.testnet", ".env.mainnet"];
const textExtensions = new Set([
  "",
  ".env",
  ".js",
  ".json",
  ".md",
  ".mjs",
  ".sol",
  ".sql",
  ".ts",
  ".tsx",
  ".yaml",
  ".yml",
]);
const secretPatterns = [
  /PRIVATE_KEY\s*=\s*(?:0x)?[a-f\d]{64}/iu,
  /(?:MNEMONIC|SEED_PHRASE)\s*=\s*[^\s#]{12,}/iu,
  /(?:API_KEY|CLIENT_SECRET|WEBHOOK_SECRET|PINATA_JWT)\s*=\s*[^\s#]{16,}/iu,
  /postgres(?:ql)?:\/\/[^\s:/]+:[^\s@]+@/iu,
  /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/u,
];

async function main() {
  const findings = [];
  const ignoreRules = new Set(
    (await readFile(path.join(root, ".gitignore"), "utf8")).split(/\r?\n/u),
  );

  for (const rule of requiredIgnoreRules) {
    if (!ignoreRules.has(rule)) findings.push(`.gitignore is missing required rule: ${rule}`);
  }

  for (const fileName of localSecretFiles) {
    const file = await stat(path.join(root, fileName));
    if ((file.mode & 0o077) !== 0) findings.push(`${fileName} must use owner-only mode 600`);
  }

  const candidateFiles = await collectCandidateFiles(root);
  for (const file of candidateFiles) {
    const source = await readFile(file, "utf8");
    for (const pattern of secretPatterns) {
      if (pattern.test(source)) {
        findings.push(`${path.relative(root, file)} contains a credential-shaped value`);
        break;
      }
    }
  }

  if (findings.length > 0) {
    console.error(findings.join("\n"));
    process.exitCode = 1;
    return;
  }

  console.log(
    `Push safety check passed (${candidateFiles.length} publishable text files inspected; docs and local environments excluded).`,
  );
}

async function collectCandidateFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && excludedDirectories.has(entry.name)) continue;
    if (entry.isFile() && excludedFiles.has(entry.name)) continue;

    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectCandidateFiles(absolutePath)));
    } else if (entry.isFile() && textExtensions.has(path.extname(entry.name))) {
      files.push(absolutePath);
    }
  }
  return files;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
