import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import type { PGlite } from "@electric-sql/pglite";
import { POST } from "../src/app/api/webhooks/twilio/inbound/route";
import { setDatabaseForTests } from "../src/db/client";
import { customers, feedbackRequests } from "../src/db/schema";
import type { Database } from "../src/db/types";
import { classifyInbound } from "../src/lib/inbound";
import { markRepairOrderPickedUp } from "../src/lib/pickup";
import { sendDueFeedback } from "../src/lib/send-due";
import {
  createCustomer,
  createRepairOrder,
  createShop,
  createTestDb,
  DAYTIME,
  resetDb,
} from "./helpers";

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
  process.env.TWILIO_AUTH_TOKEN = "twilio-test-token";
  process.env.APP_BASE_URL = "https://example.com";
});

afterAll(async () => {
  setDatabaseForTests(null);
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.APP_BASE_URL;
  await client.close();
});

function sign(params: Record<string, string>): string {
  const url = "https://example.com/api/webhooks/twilio/inbound";
  const payload = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + params[key], url);
  return createHmac("sha1", "twilio-test-token").update(payload).digest("base64");
}

async function postInbound(params: Record<string, string>, signature = sign(params)) {
  return POST(
    new Request("https://example.com/api/webhooks/twilio/inbound", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-twilio-signature": signature,
      },
      body: new URLSearchParams(params),
    }),
  );
}

test("classifies STOP, HELP, and START", () => {
  expect(classifyInbound({ body: "stop", optOutType: null })).toBe("opt_out");
  expect(classifyInbound({ body: "hello", optOutType: "STOP" })).toBe("opt_out");
  expect(classifyInbound({ body: "HELP", optOutType: "HELP" })).toBe("help");
  expect(classifyInbound({ body: "Help", optOutType: null })).toBe("help");
  expect(classifyInbound({ body: "START", optOutType: null })).toBe("opt_in");
  expect(classifyInbound({ body: "thanks", optOutType: null })).toBe("ignore");
});

test("STOP records opt-out once, HELP does not, and the cron will not text them", async () => {
  const shop = await createShop(db);
  const customer = await createCustomer(db, shop.id, { phoneE164: "+15555550123" });
  const repairOrder = await createRepairOrder(db, { shopId: shop.id, customerId: customer.id });
  await markRepairOrderPickedUp(db, {
    repairOrderId: repairOrder.id,
    pickedUpAt: new Date("2026-06-15T16:00:00.000Z"),
    random: () => 0,
  });

  const help = await postInbound({ From: "+15555550123", Body: "HELP", OptOutType: "HELP" });
  expect(help.status).toBe(200);
  expect(await help.text()).toContain("<Response></Response>");
  let [stored] = await db.select().from(customers).where(eq(customers.id, customer.id));
  expect(stored?.optedOutAt).toBeNull();

  const stoppedAt = new Date("2026-06-15T17:00:00.000Z");
  const firstStop = await postInbound({ From: "+15555550123", Body: "STOP", OptOutType: "STOP" });
  expect(firstStop.status).toBe(200);
  [stored] = await db.select().from(customers).where(eq(customers.id, customer.id));
  const optedOutAt = stored?.optedOutAt;
  expect(optedOutAt).not.toBeNull();

  await postInbound({ From: "+15555550123", Body: "STOPALL", OptOutType: "STOP" });
  [stored] = await db.select().from(customers).where(eq(customers.id, customer.id));
  expect(stored?.optedOutAt?.toISOString()).toBe(optedOutAt?.toISOString());
  expect(stoppedAt.getTime()).toBeLessThan(Date.now() + 1);

  const unsigned = await postInbound(
    { From: "+15555550123", Body: "START", OptOutType: "START" },
    "not-a-signature",
  );
  expect(unsigned.status).toBe(403);
  [stored] = await db.select().from(customers).where(eq(customers.id, customer.id));
  expect(stored?.optedOutAt).not.toBeNull();

  const sender = { sent: 0, async send() { this.sent += 1; return { messageSid: "SM1" }; } };
  const result = await sendDueFeedback(db, {
    sender,
    now: DAYTIME,
    appBaseUrl: "http://localhost:3000",
  });
  expect(result.skipped).toBe(1);
  expect(sender.sent).toBe(0);
  const [request] = await db.select().from(feedbackRequests);
  expect(request?.status).toBe("skipped");
  expect(request?.skipReason).toBe("opted_out");

  const start = await postInbound({ From: "+15555550123", Body: "START", OptOutType: "START" });
  expect(start.status).toBe(200);
  [stored] = await db.select().from(customers).where(eq(customers.id, customer.id));
  expect(stored?.optedOutAt).toBeNull();
  expect(stored?.smsConsentAt).not.toBeNull();
});
