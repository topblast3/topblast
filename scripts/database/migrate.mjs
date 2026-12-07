import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

import pg from "pg";

const root = process.cwd();
const environmentFile = process.argv[2];
if (!environmentFile) fail("Usage: node scripts/database/migrate.mjs <environment-file>");

const environmentPath = path.resolve(root, environmentFile);
const metadata = await stat(environmentPath);
if ((metadata.mode & 0o077) !== 0) fail(`${path.basename(environmentPath)} must use mode 600`);

const environment = parseEnvironment(await readFile(environmentPath, "utf8"));
const databaseUrl = environment.DATABASE_URL;
if (!databaseUrl) fail("DATABASE_URL is required");
// Mainnet and testnet share one database and are kept apart by schema: every migration, and
// the topblast_schema_migrations ledger itself, is created in DATABASE_SCHEMA (default public).
const schema = environment.DATABASE_SCHEMA?.trim() || "public";
if (!/^[a-z_][a-z0-9_]*$/u.test(schema)) fail("DATABASE_SCHEMA must be a lowercase Postgres identifier");

const client = new pg.Client({ connectionString: databaseUrl, ssl: { rejectUnauthorized: false } });
await client.connect();

try {
  await client.query("select pg_advisory_lock($1)", [4_663_046_630]);
  await client.query(`create schema if not exists "${schema}"`);
  await client.query(`set search_path to "${schema}"`);
  console.log(`Migrating schema ${schema}`);
  await client.query(`
    create table if not exists topblast_schema_migrations (
      name text primary key,
      checksum text not null,
      applied_at timestamptz not null default now()
    )
  `);

  const directory = path.join(root, "supabase", "migrations");
  const names = (await readdir(directory)).filter((name) => /^\d{4}_.+\.sql$/u.test(name)).sort();
  let applied = 0;

  for (const name of names) {
    const source = await readFile(path.join(directory, name), "utf8");
    const checksum = createHash("sha256").update(source).digest("hex");
    const existing = await client.query(
      "select checksum from topblast_schema_migrations where name = $1",
      [name],
    );
    if (existing.rows[0]?.checksum !== undefined && existing.rows[0].checksum !== checksum) {
      fail(`Applied migration changed: ${name}`);
    }
    if (existing.rows[0]) continue;

    await applyMigration(client, name, source, checksum);
    applied += 1;
  }

  console.log(
    `Database migrations complete (${applied} applied, ${names.length - applied} current).`,
  );
} finally {
  await client.query("select pg_advisory_unlock($1)", [4_663_046_630]).catch(() => undefined);
  await client.end();
}

async function applyMigration(database, name, source, checksum) {
  await database.query("begin");
  try {
    await database.query(stripTransactionWrapper(source, name));
    await database.query(
      "insert into topblast_schema_migrations (name, checksum) values ($1, $2)",
      [name, checksum],
    );
    await database.query("commit");
    console.log(`Applied ${name}`);
  } catch (error) {
    await database.query("rollback");
    throw error;
  }
}

function stripTransactionWrapper(source, name) {
  const match = /^\s*begin;([\s\S]*?)commit;\s*$/iu.exec(source);
  if (!match?.[1]) fail(`Migration must have one outer transaction: ${name}`);
  return match[1];
}

function parseEnvironment(source) {
  const values = {};
  for (const rawLine of source.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) fail("Environment file contains an invalid entry");
    const key = line.slice(0, separator).trim();
    values[key] = unquote(line.slice(separator + 1).trim());
  }
  return values;
}

function unquote(value) {
  if (value.length < 2) return value;
  const doubleQuoted = value.startsWith('"') && value.endsWith('"');
  const singleQuoted = value.startsWith("'") && value.endsWith("'");
  return doubleQuoted || singleQuoted ? value.slice(1, -1) : value;
}

function fail(message) {
  throw new Error(message);
}
