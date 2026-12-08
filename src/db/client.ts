import { mkdirSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import postgres from "postgres";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import { readEnv } from "../lib/env";
import * as schema from "./schema";
import type { Database } from "./types";

const globalForDb = globalThis as unknown as {
  collectDb?: Database;
  collectReady?: Promise<Database>;
  collectClose?: () => Promise<void>;
};

export function migrationsFolder(): string {
  return path.join(process.cwd(), "drizzle");
}

export function setDatabaseForTests(db: Database | null): void {
  if (db) {
    globalForDb.collectDb = db;
    globalForDb.collectReady = Promise.resolve(db);
    return;
  }
  globalForDb.collectDb = undefined;
  globalForDb.collectReady = undefined;
}

export async function getDb(): Promise<Database> {
  if (globalForDb.collectDb) return globalForDb.collectDb;
  if (!globalForDb.collectReady) {
    globalForDb.collectReady = openAppDatabase().then((db) => {
      globalForDb.collectDb = db;
      return db;
    });
  }
  return globalForDb.collectReady;
}

async function openAppDatabase(): Promise<Database> {
  const env = readEnv();
  if (env.DATABASE_URL) {
    const sql = postgres(env.DATABASE_URL, {
      max: 1,
      // Neon’s pooled connection does not support prepared statements.
      prepare: false,
    });
    globalForDb.collectClose = () => sql.end({ timeout: 5 });
    return drizzlePostgres(sql, { schema }) as unknown as Database;
  }

  const dataDir = env.PGLITE_DATA_DIR ?? path.join(process.cwd(), ".data", "pglite");
  mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder: migrationsFolder() });
  globalForDb.collectClose = () => client.close();
  return db as unknown as Database;
}

export async function closeDb(): Promise<void> {
  const close = globalForDb.collectClose;
  globalForDb.collectDb = undefined;
  globalForDb.collectReady = undefined;
  globalForDb.collectClose = undefined;
  if (close) await close();
}

export async function migrateAndClose(): Promise<void> {
  const env = readEnv();
  if (env.DATABASE_URL) {
    const sql = postgres(env.DATABASE_URL, { max: 1, prepare: false });
    const db = drizzlePostgres(sql, { schema });
    await migratePostgres(db, { migrationsFolder: migrationsFolder() });
    await sql.end({ timeout: 5 });
    return;
  }

  const dataDir = env.PGLITE_DATA_DIR ?? path.join(process.cwd(), ".data", "pglite");
  mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder: migrationsFolder() });
  await client.close();
}
