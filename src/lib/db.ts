import fs from "node:fs";
import path from "node:path";
import { env } from "./env";

export type Row = Record<string, any>;
export interface Db {
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
}

type Backend =
  | { kind: "pglite"; pg: import("@electric-sql/pglite").PGlite }
  | { kind: "neon"; pool: import("@neondatabase/serverless").Pool };

const g = globalThis as unknown as { __glowleafDb?: Promise<Backend> };

export function migrationSql(): string {
  return fs.readFileSync(path.join(process.cwd(), "db", "migration.sql"), "utf8");
}

async function init(): Promise<Backend> {
  const url = env.databaseUrl;
  if (url.startsWith("pglite://")) {
    // Local / test backend: real Postgres compiled to WASM, in-process.
    const { PGlite } = await import("@electric-sql/pglite");
    const target = url.slice("pglite://".length);
    const pg = target === "memory" ? new PGlite() : new PGlite(target);
    await pg.exec(migrationSql());
    return { kind: "pglite", pg };
  }
  const { Pool } = await import("@neondatabase/serverless");
  return { kind: "neon", pool: new Pool({ connectionString: url }) };
}

function backend(): Promise<Backend> {
  if (!g.__glowleafDb) g.__glowleafDb = init();
  return g.__glowleafDb;
}

/** Reset the singleton (tests). */
export async function resetDb() {
  if (g.__glowleafDb) {
    const b = await g.__glowleafDb;
    if (b.kind === "pglite") await b.pg.close();
    else await b.pool.end();
  }
  g.__glowleafDb = undefined;
}

/** Single statement outside a transaction. Never call this from inside tx(). */
export async function q<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  const b = await backend();
  if (b.kind === "pglite") return (await b.pg.query<T>(text, params)).rows;
  return (await b.pool.query(text, params)).rows as T[];
}

/** Run fn in a transaction. Everything inside must use the db it is given. */
export async function tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
  const b = await backend();
  if (b.kind === "pglite") {
    return b.pg.transaction(async (t) =>
      fn({ query: async <R,>(s: string, p: unknown[] = []) => (await t.query<R>(s, p)).rows }),
    );
  }
  const client = await b.pool.connect();
  try {
    await client.query("begin");
    const out = await fn({ query: async <R,>(s: string, p: unknown[] = []) => (await client.query(s, p)).rows as R[] });
    await client.query("commit");
    return out;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
