import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const workspaceRoot = process.cwd();
const ignoredDirectoryNames = new Set(["node_modules", "dist", "coverage", "cache", "out"]);
const ignoredFileNames = new Set(["package-lock.json"]);
const textExtensions = new Set([
  ".css",
  ".env",
  ".html",
  ".js",
  ".json",
  ".jsonc",
  ".jsx",
  ".md",
  ".mjs",
  ".sol",
  ".sql",
  ".ts",
  ".tsx",
  ".txt",
  ".yaml",
  ".yml",
]);

// Split words prevent this scanner from reporting its own dictionary.
const disallowedWords = [
  ["a", "gar"].join(""),
  ["a", "kan"].join(""),
  ["ba", "hasa"].join(""),
  ["be", "lum"].join(""),
  ["bi", "sa"].join(""),
  ["bu", "at"].join(""),
  ["da", "lam"].join(""),
  ["da", "n"].join(""),
  ["da", "ri"].join(""),
  ["de", "ngan"].join(""),
  ["ha", "rus"].join(""),
  ["ja", "ngan"].join(""),
  ["ke", "rja"].join(""),
  ["mu", "dah"].join(""),
  ["pa", "da"].join(""),
  ["se", "bagai"].join(""),
  ["se", "be", "lum"].join(""),
  ["se", "luruh"].join(""),
  ["se", "telah"].join(""),
  ["su", "dah"].join(""),
  ["ta", "npa"].join(""),
  ["te", "tap"].join(""),
  ["ti", "dak"].join(""),
  ["un", "tuk"].join(""),
  ["ya", "ng"].join(""),
];

const disallowedPattern = new RegExp(`\\b(?:${disallowedWords.join("|")})\\b`, "giu");

function isTextFile(fileName) {
  if (fileName === ".env.example" || fileName === ".editorconfig" || fileName === ".nvmrc") {
    return true;
  }

  return textExtensions.has(path.extname(fileName));
}

async function collectTextFiles(absoluteDirectory) {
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
      files.push(...(await collectTextFiles(absolutePath)));
      continue;
    }

    if (entry.isFile() && isTextFile(entry.name)) {
      files.push(absolutePath);
    }
  }

  return files;
}

async function scanFile(absolutePath) {
  const source = await readFile(absolutePath, "utf8");
  const findings = [];

  for (const match of source.matchAll(disallowedPattern)) {
    const lineNumber = source.slice(0, match.index).split("\n").length;
    findings.push(`${path.relative(workspaceRoot, absolutePath)}:${lineNumber}`);
  }

  return findings;
}

async function main() {
  const files = await collectTextFiles(workspaceRoot);
  const findings = (await Promise.all(files.map(scanFile))).flat();

  if (findings.length > 0) {
    console.error(`Non-English project text requires review:\n${findings.join("\n")}`);
    process.exitCode = 1;
    return;
  }

  console.log(`English-language scan passed (${files.length} text files scanned).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
