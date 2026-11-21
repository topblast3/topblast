import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import ts from "typescript";

const workspaceRoot = process.cwd();
const sourceRoots = ["apps", "packages"];
const maximumFileLines = 250;
const maximumFunctionLines = 40;
const maximumComplexity = 10;
const maximumParameters = 4;
const complexitySyntaxKinds = new Set([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.CaseClause,
  ts.SyntaxKind.CatchClause,
  ts.SyntaxKind.ConditionalExpression,
]);

async function collectTypeScriptFiles(absoluteDirectory) {
  const entries = await readdir(absoluteDirectory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === "dist") {
      continue;
    }

    const absolutePath = path.join(absoluteDirectory, entry.name);

    if (entry.isDirectory()) {
      files.push(...(await collectTypeScriptFiles(absolutePath)));
      continue;
    }

    if (entry.isFile() && /\.tsx?$/u.test(entry.name)) {
      files.push(absolutePath);
    }
  }

  return files;
}

function isFunctionNode(node) {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node)
  );
}

function isComplexityNode(node) {
  if (complexitySyntaxKinds.has(node.kind)) {
    return true;
  }

  if (!ts.isBinaryExpression(node)) {
    return false;
  }

  return [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken].includes(
    node.operatorToken.kind,
  );
}

function countComplexity(functionNode) {
  let complexity = 1;

  function visit(node) {
    if (node !== functionNode && isFunctionNode(node)) {
      return;
    }

    if (isComplexityNode(node)) {
      complexity += 1;
    }

    ts.forEachChild(node, visit);
  }

  ts.forEachChild(functionNode, visit);
  return complexity;
}

function describeFunction(functionNode) {
  if ("name" in functionNode && functionNode.name && ts.isIdentifier(functionNode.name)) {
    return functionNode.name.text;
  }

  return "anonymous function";
}

function inspectFunctions(sourceFile, relativePath) {
  const findings = [];

  function visit(node) {
    if (isFunctionNode(node)) {
      const startLine = sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      const endLine = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
      const functionName = describeFunction(node);

      if (endLine - startLine + 1 > maximumFunctionLines) {
        findings.push(`${relativePath}:${startLine} ${functionName} exceeds 40 lines`);
      }

      if (node.parameters.length > maximumParameters) {
        findings.push(`${relativePath}:${startLine} ${functionName} exceeds 4 parameters`);
      }

      if (countComplexity(node) > maximumComplexity) {
        findings.push(`${relativePath}:${startLine} ${functionName} exceeds complexity 10`);
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return findings;
}

async function inspectFile(absolutePath) {
  const relativePath = path.relative(workspaceRoot, absolutePath);
  const source = await readFile(absolutePath, "utf8");
  const findings = [];

  if (source.split("\n").length > maximumFileLines) {
    findings.push(`${relativePath}: file exceeds ${maximumFileLines} lines`);
  }

  const scriptKind = absolutePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(
    relativePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );

  findings.push(...inspectFunctions(sourceFile, relativePath));
  return findings;
}

async function main() {
  const nestedFiles = await Promise.all(
    sourceRoots.map((root) => collectTypeScriptFiles(path.join(workspaceRoot, root))),
  );
  const files = nestedFiles.flat();
  const findings = (await Promise.all(files.map(inspectFile))).flat();

  if (findings.length > 0) {
    console.error(findings.join("\n"));
    process.exitCode = 1;
    return;
  }

  console.log(`TypeScript structure check passed (${files.length} files scanned).`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
