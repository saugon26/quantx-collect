import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import type { Database } from "../src/db/types";
import { reviews } from "../src/db/schema";
import {
  readSampleReviews,
  SAMPLE_REVIEW_TEST_RATINGS,
  seedSampleReviews,
} from "../src/lib/seed-reviews";
import { createShop, createTestDb, resetDb } from "./helpers";

let db: Database;
let client: PGlite;

beforeAll(async () => {
  const created = await createTestDb();
  db = created.db;
  client = created.client;
});

beforeEach(async () => {
  await resetDb(client);
});

afterAll(async () => {
  await client.close();
});

test("loads the owner fixture with explicit test ratings and does not duplicate on rerun", async () => {
  const fixture = readSampleReviews();
  expect(fixture.reviews.map((review) => review.rating)).toEqual([null, null, null]);
  expect(fixture.reviews.map((review) => review.id)).toEqual(["sample-1", "sample-2", "sample-3"]);

  const shop = await createShop(db, { slug: "sample-shop" });
  await seedSampleReviews(db, { shopId: shop.id, fixture });
  await seedSampleReviews(db, { shopId: shop.id, fixture });

  const rows = await db.select().from(reviews);
  expect(rows).toHaveLength(3);
  const byExternal = Object.fromEntries(rows.map((row) => [row.externalId, row]));
  expect(byExternal["sample-1"]?.rating).toBe(SAMPLE_REVIEW_TEST_RATINGS["sample-1"].rating);
  expect(byExternal["sample-2"]?.rating).toBe(SAMPLE_REVIEW_TEST_RATINGS["sample-2"].rating);
  expect(byExternal["sample-3"]?.rating).toBe(SAMPLE_REVIEW_TEST_RATINGS["sample-3"].rating);
  expect(byExternal["sample-1"]?.rating).toBe(5);
  expect(byExternal["sample-2"]?.rating).toBe(1);
  expect(byExternal["sample-3"]?.rating).toBe(2);
  expect(byExternal["sample-1"]?.text).toBe(fixture.reviews[0]?.text);
  expect(byExternal["sample-2"]?.text).toBe(fixture.reviews[1]?.text);
  expect(byExternal["sample-3"]?.text).toBe(fixture.reviews[2]?.text);
  expect(byExternal["sample-1"]?.author).toBeNull();
  expect(byExternal["sample-1"]?.source).toBe("google");
  expect(byExternal["sample-1"]?.createdAt.toISOString()).toBe(
    SAMPLE_REVIEW_TEST_RATINGS["sample-1"].createdAt,
  );
});
