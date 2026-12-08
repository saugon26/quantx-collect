import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { migrationsFolder } from "../src/db/client";
import * as schema from "../src/db/schema";
import { customers, repairOrders, shops } from "../src/db/schema";
import type { Database } from "../src/db/types";

export const DAYTIME = new Date("2026-06-15T18:00:00.000Z");
export const QUIET_EVENING = new Date("2026-06-16T03:30:00.000Z");
export const GOOGLE_REVIEW_URL =
  "https://search.google.com/local/writereview?placeid=test-shop";

let phoneCounter = 2000;

export function nextPhone(): string {
  phoneCounter += 1;
  return `+1555555${String(phoneCounter).padStart(4, "0")}`;
}

export async function createTestDb(): Promise<{ db: Database; client: PGlite }> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: migrationsFolder() });
  return { db: db as unknown as Database, client };
}

export async function resetDb(client: PGlite): Promise<void> {
  await client.exec(`
    TRUNCATE TABLE
      feedback_response_theme,
      feedback_response,
      feedback_request,
      repair_order,
      alert,
      review,
      customer,
      shop
    RESTART IDENTITY CASCADE;
  `);
}

export async function createShop(
  db: Database,
  overrides: Partial<typeof shops.$inferInsert> = {},
) {
  const [shop] = await db
    .insert(shops)
    .values({
      name: "Riverside Auto",
      slug: `shop-${Math.random().toString(36).slice(2, 10)}`,
      timezone: "America/Chicago",
      quietHoursStart: "21:00:00",
      quietHoursEnd: "08:00:00",
      googleReviewUrl: GOOGLE_REVIEW_URL,
      ownerContact: "owner@riverside.example",
      ...overrides,
    })
    .returning();
  if (!shop) throw new Error("shop insert failed");
  return shop;
}

export async function createCustomer(
  db: Database,
  shopId: string,
  overrides: Partial<typeof customers.$inferInsert> = {},
) {
  const [customer] = await db
    .insert(customers)
    .values({
      shopId,
      name: "Jane Cole",
      phoneE164: nextPhone(),
      smsConsentAt: new Date("2026-06-01T15:00:00.000Z"),
      smsConsentSource: "verbal",
      ...overrides,
    })
    .returning();
  if (!customer) throw new Error("customer insert failed");
  return customer;
}

export async function createRepairOrder(
  db: Database,
  input: { shopId: string; customerId: string; service?: string; externalId?: string },
) {
  const [repairOrder] = await db
    .insert(repairOrders)
    .values({
      shopId: input.shopId,
      customerId: input.customerId,
      externalId: input.externalId ?? `ro-${Math.random().toString(36).slice(2, 10)}`,
      source: "manual",
      serviceDescription: input.service ?? "brake job",
      completedAt: new Date("2026-06-15T15:00:00.000Z"),
    })
    .returning();
  if (!repairOrder) throw new Error("repair order insert failed");
  return repairOrder;
}
