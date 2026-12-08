import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import type { PGlite } from "@electric-sql/pglite";
import type { Database } from "../src/db/types";
import {
  customers,
  feedbackRequests,
  feedbackResponses,
  repairOrders,
  reviews,
} from "../src/db/schema";
import { markRepairOrderPickedUp } from "../src/lib/pickup";
import { createCustomer, createRepairOrder, createShop, createTestDb, resetDb } from "./helpers";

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

test("rejects illegal phones, half-filled consent, ratings, and duplicate requests", async () => {
  const shop = await createShop(db);
  await expect(
    createCustomer(db, shop.id, { phoneE164: "5551234567" }),
  ).rejects.toThrow();
  await expect(
    db.insert(customers).values({
      shopId: shop.id,
      name: "Pat Lee",
      phoneE164: "+15555550199",
      smsConsentAt: new Date(),
      smsConsentSource: null,
    }),
  ).rejects.toThrow();

  const customer = await createCustomer(db, shop.id);
  const repairOrder = await createRepairOrder(db, { shopId: shop.id, customerId: customer.id });
  const pickup = await markRepairOrderPickedUp(db, { repairOrderId: repairOrder.id, random: () => 0 });
  await expect(
    db.insert(feedbackRequests).values({
      repairOrderId: repairOrder.id,
      shopId: shop.id,
      status: "scheduled",
      channel: "sms",
      scheduledSendAt: new Date(),
      token: "a".repeat(43),
    }),
  ).rejects.toThrow();

  await expect(
    db.insert(feedbackResponses).values({
      shopId: shop.id,
      feedbackRequestId: pickup.feedbackRequestId,
      rating: 6,
    }),
  ).rejects.toThrow();

  await expect(
    db.update(feedbackRequests).set({
      status: "sent",
      sentAt: new Date(),
      claimedAt: new Date(),
    }).where(eq(feedbackRequests.id, pickup.feedbackRequestId)),
  ).rejects.toThrow();

  await expect(
    db.insert(reviews).values({
      shopId: shop.id,
      source: "google",
      externalId: "bad-rating",
      rating: 6,
      text: "nope",
      author: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    }),
  ).rejects.toThrow();

  const [review] = await db
    .insert(reviews)
    .values({
      shopId: shop.id,
      source: "google",
      externalId: "unknown-rating",
      rating: null,
      text: "stars were not on the card",
      author: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    })
    .returning();
  expect(review?.rating).toBeNull();

  await expect(
    createShop(db, {
      slug: "bad-quiet",
      quietHoursStart: "09:00:00",
      quietHoursEnd: "09:00:00",
    }),
  ).rejects.toThrow();
});

test("a repair order cannot point at another shop's customer, and a response cannot point at another shop's request", async () => {
  const shopA = await createShop(db, { slug: "shop-a", name: "Shop A" });
  const shopB = await createShop(db, { slug: "shop-b", name: "Shop B" });
  const customer = await createCustomer(db, shopA.id);
  await expect(
    db.insert(repairOrders).values({
      shopId: shopB.id,
      customerId: customer.id,
      externalId: "cross",
      source: "manual",
      serviceDescription: "oil change",
    }),
  ).rejects.toThrow();

  const repairOrder = await createRepairOrder(db, { shopId: shopA.id, customerId: customer.id });
  const pickup = await markRepairOrderPickedUp(db, { repairOrderId: repairOrder.id, random: () => 0 });
  await expect(
    db.insert(feedbackResponses).values({
      shopId: shopB.id,
      feedbackRequestId: pickup.feedbackRequestId,
      rating: 2,
    }),
  ).rejects.toThrow();

  const [qr] = await db
    .insert(feedbackResponses)
    .values({ shopId: shopB.id, feedbackRequestId: null, rating: 5 })
    .returning();
  expect(qr?.feedbackRequestId).toBeNull();
});
