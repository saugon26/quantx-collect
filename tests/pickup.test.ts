import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import type { PGlite } from "@electric-sql/pglite";
import { setDatabaseForTests } from "../src/db/client";
import type { Database } from "../src/db/types";
import { feedbackRequests, repairOrders } from "../src/db/schema";
import { pickupDelayMinutes, markRepairOrderPickedUp, recordManualPickup } from "../src/lib/pickup";
import { POST } from "../src/app/api/repair-orders/[id]/pickup/route";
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
  setDatabaseForTests(db);
  process.env.PICKUP_WEBHOOK_SECRET = "test-pickup-secret";
});

afterAll(async () => {
  setDatabaseForTests(null);
  delete process.env.PICKUP_WEBHOOK_SECRET;
  await client.close();
});

test("pickup delay is an inclusive 30 to 90 minutes", () => {
  expect(pickupDelayMinutes(() => 0)).toBe(30);
  expect(pickupDelayMinutes(() => 0.999999)).toBe(90);
});

test("duplicate pickup webhook creates one feedback request and does not move the send", async () => {
  const shop = await createShop(db);
  const customer = await createCustomer(db, shop.id);
  const repairOrder = await createRepairOrder(db, { shopId: shop.id, customerId: customer.id });
  const pickedUpAt = new Date("2026-06-15T16:00:00.000Z");

  const first = await markRepairOrderPickedUp(db, {
    repairOrderId: repairOrder.id,
    pickedUpAt,
    random: () => 0,
  });
  const second = await markRepairOrderPickedUp(db, {
    repairOrderId: repairOrder.id,
    pickedUpAt: new Date("2026-07-01T00:00:00.000Z"),
    random: () => 0.999999,
  });

  expect(first.created).toBe(true);
  expect(first.scheduledSendAt.toISOString()).toBe("2026-06-15T16:30:00.000Z");
  expect(second.created).toBe(false);
  expect(second.feedbackRequestId).toBe(first.feedbackRequestId);
  expect(second.scheduledSendAt.toISOString()).toBe(first.scheduledSendAt.toISOString());

  const requests = await db.select().from(feedbackRequests);
  expect(requests).toHaveLength(1);
  const [stored] = await db.select().from(repairOrders).where(eq(repairOrders.id, repairOrder.id));
  expect(stored?.pickedUpAt?.toISOString()).toBe(pickedUpAt.toISOString());

  const call = () =>
    POST(new Request(`http://localhost:3000/api/repair-orders/${repairOrder.id}/pickup`, {
      method: "POST",
      headers: { authorization: "Bearer test-pickup-secret" },
    }), { params: Promise.resolve({ id: repairOrder.id }) });

  const firstHttp = await call();
  const secondHttp = await call();
  expect(firstHttp.status).toBe(200);
  expect(secondHttp.status).toBe(200);
  const firstBody = await firstHttp.json();
  const secondBody = await secondHttp.json();
  expect(firstBody.created).toBe(false);
  expect(secondBody.created).toBe(false);
  expect(secondBody.feedbackRequestId).toBe(first.feedbackRequestId);
  expect(await db.select().from(feedbackRequests)).toHaveLength(1);
  expect(firstBody.token).toBeUndefined();
});

test("pickup webhook rejects a missing secret and does not mark the vehicle picked up", async () => {
  const shop = await createShop(db);
  const customer = await createCustomer(db, shop.id);
  const repairOrder = await createRepairOrder(db, { shopId: shop.id, customerId: customer.id });
  const response = await POST(
    new Request(`http://localhost:3000/api/repair-orders/${repairOrder.id}/pickup`, { method: "POST" }),
    { params: Promise.resolve({ id: repairOrder.id }) },
  );
  expect(response.status).toBe(401);
  const [stored] = await db.select().from(repairOrders);
  expect(stored?.pickedUpAt).toBeNull();
  expect(await db.select().from(feedbackRequests)).toHaveLength(0);
});

test("manual pickup records consent and a second call with the same ticket does not create another request", async () => {
  const shop = await createShop(db);
  const first = await recordManualPickup(db, {
    shopId: shop.id,
    customerName: "Jane Cole",
    phone: "(555) 555-0199",
    serviceDescription: "brake job",
    smsConsent: true,
    externalId: "ticket-19",
    now: new Date("2026-06-15T16:00:00.000Z"),
    random: () => 0,
  });
  const second = await recordManualPickup(db, {
    shopId: shop.id,
    customerName: "Jane Cole",
    phone: "5555550199",
    serviceDescription: "brake job",
    smsConsent: true,
    externalId: "ticket-19",
    now: new Date("2026-07-01T00:00:00.000Z"),
    random: () => 0.5,
  });
  expect(first.created).toBe(true);
  expect(first.delivery).toBe("scheduled");
  expect(second.created).toBe(false);
  expect(second.feedbackRequestId).toBe(first.feedbackRequestId);
  expect(await db.select().from(feedbackRequests)).toHaveLength(1);

  const quiet = await recordManualPickup(db, {
    shopId: shop.id,
    customerName: "Pat Lee",
    phone: "555-555-0188",
    serviceDescription: "oil change",
    smsConsent: false,
    externalId: "ticket-20",
    random: () => 0,
  });
  expect(quiet.delivery).toBe("no_consent");
});
