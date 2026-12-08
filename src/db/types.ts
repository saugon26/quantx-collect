import type { ExtractTablesWithRelations } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

export type CollectSchema = typeof schema;

export type Database = PgDatabase<
  PgQueryResultHKT,
  CollectSchema,
  ExtractTablesWithRelations<CollectSchema>
>;
