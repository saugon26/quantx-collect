import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { setDatabaseForTests } from "../src/db/client";
import type { Database } from "../src/db/types";
import { feedbackRequests } from "../src/db/schema";
import { markRepairOrderPickedUp } from "../src/lib/pickup";
import { sendDueFeedback } from "../src/lib/send-due";
import { createSmsSender, type SmsMessage, type SmsSender } from "../src/lib/sender";
import { GET } from "../src/app/api/cron/send-feedback/route";
import {
  createCustomer,
  createRepairOrder,
  createShop,
  createTestDb,
  DAYTIME,
  QUIET_EVENING,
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
});

afterAll(async () => {
  setDatabaseForTests(null);
  delete process.env.CRON_SECRET;
  delete process.env.SMS_LIVE_SENDING;
  await client.close();
});

function recordingSender(): SmsSender & { sent: SmsMessage[] } {
  const sent: SmsMessage[] = [];
  return {
    sent,
    async send(message) {
      sent.push(message);
      return { messageSid: `SM${sent.length}` };
    },
  };
}

async function dueRequest(
  options: {
    consent?: boolean;
    optedOut?: boolean;
    pickedUpAt?: Date;
    name?: string;
    service?: string;
  } = {},
) {
  const shop = await createShop(db);
  const customer = await createCustomer(db, shop.id, {
    name: options.name ?? "Jane Cole",
    smsConsentAt: options.consent === false ? null : new Date("2026-06-01T15:00:00.000Z"),
    smsConsentSource: options.consent === false ? null : "verbal",
    optedOutAt: options.optedOut ? new Date("2026-06-02T15:00:00.000Z") : null,
  });
  const repairOrder = await createRepairOrder(db, {
    shopId: shop.id,
    customerId: customer.id,
    service: options.service ?? "brake job",
  });
  const pickup = await markRepairOrderPickedUp(db, {
    repairOrderId: repairOrder.id,
    pickedUpAt: options.pickedUpAt ?? new Date("2026-06-15T16:00:00.000Z"),
    random: () => 0,
  });
  return { shop, customer, repairOrder, pickup };
}

test("cron run twice sends one message", async () => {
  const { pickup } = await dueRequest();
  const sender = recordingSender();
  const first = await sendDueFeedback(db, {
    sender,
    now: DAYTIME,
    appBaseUrl: "http://localhost:3000",
  });
  const second = await sendDueFeedback(db, {
    sender,
    now: DAYTIME,
    appBaseUrl: "http://localhost:3000",
  });
  expect(first.sent).toBe(1);
  expect(second.sent).toBe(0);
  expect(sender.sent).toHaveLength(1);
  expect(sender.sent[0]?.body).toBe(
    `Hi Jane Cole, thanks for choosing Riverside Auto. How did everything go with your brake job? Tap for quick private feedback: http://localhost:3000/f/${pickup.token}`,
  );
  const rows = await db.select().from(feedbackRequests);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.status).toBe("sent");
  expect(rows[0]?.messageSid).toBe("SM1");
});

test("a second cron during an in-flight send does not send", async () => {
  await dueRequest();
  let nestedSent = -1;
  let statusDuringSend = "";
  const sender: SmsSender = {
    async send() {
      const [row] = await db.select().from(feedbackRequests);
      statusDuringSend = row?.status ?? "";
      const nested = await sendDueFeedback(db, {
        sender: {
          async send() {
            throw new Error("second send");
          },
        },
        now: DAYTIME,
        appBaseUrl: "http://localhost:3000",
      });
      nestedSent = nested.sent;
      return { messageSid: "SM_first" };
    },
  };
  const result = await sendDueFeedback(db, {
    sender,
    now: DAYTIME,
    appBaseUrl: "http://localhost:3000",
  });
  expect(statusDuringSend).toBe("sending");
  expect(nestedSent).toBe(0);
  expect(result.sent).toBe(1);
  const rows = await db.select().from(feedbackRequests);
  expect(rows.filter((row) => row.status === "sent")).toHaveLength(1);
});

test("no consent and opted out customers are not texted", async () => {
  await dueRequest({ consent: false, name: "Pat Lee" });
  await dueRequest({ optedOut: true, name: "Riley Chen" });
  const sender = recordingSender();
  const result = await sendDueFeedback(db, {
    sender,
    now: DAYTIME,
    appBaseUrl: "http://localhost:3000",
  });
  expect(sender.sent).toHaveLength(0);
  expect(result.sent).toBe(0);
  expect(result.skipped).toBe(2);
  const rows = await db.select().from(feedbackRequests);
  expect(rows.map((row) => row.status).sort()).toEqual(["skipped", "skipped"]);
  expect(rows.map((row) => row.skipReason).sort()).toEqual(["no_consent", "opted_out"]);
  expect(rows.every((row) => row.sentAt == null && row.messageSid == null)).toBe(true);
});

test("quiet hours defer the send instead of texting", async () => {
  await dueRequest({ pickedUpAt: new Date("2026-06-16T02:00:00.000Z") });
  const sender = recordingSender();
  const result = await sendDueFeedback(db, {
    sender,
    now: QUIET_EVENING,
    appBaseUrl: "http://localhost:3000",
  });
  expect(sender.sent).toHaveLength(0);
  expect(result.deferred).toBe(1);
  expect(result.sent).toBe(0);
  const [row] = await db.select().from(feedbackRequests);
  expect(row?.status).toBe("scheduled");
  expect(row?.scheduledSendAt.toISOString()).toBe("2026-06-16T13:00:00.000Z");
});

test("the default sender is a dry run and does not call Twilio", async () => {
  await dueRequest();
  delete process.env.SMS_LIVE_SENDING;
  let calledTwilio = false;
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input).includes("twilio.com")) calledTwilio = true;
    return original(input, init);
  };
  try {
    const result = await sendDueFeedback(db, {
      sender: createSmsSender({}),
      now: DAYTIME,
      appBaseUrl: "http://localhost:3000",
    });
    expect(result.sent).toBe(1);
    expect(calledTwilio).toBe(false);
    const [row] = await db.select().from(feedbackRequests);
    expect(row?.messageSid?.startsWith("dryrun_")).toBe(true);
  } finally {
    globalThis.fetch = original;
  }
});

test("a failed send releases the claim", async () => {
  await dueRequest();
  const result = await sendDueFeedback(db, {
    sender: {
      async send() {
        throw new Error("network down");
      },
    },
    now: DAYTIME,
    appBaseUrl: "http://localhost:3000",
  });
  expect(result.failed).toBe(1);
  const [row] = await db.select().from(feedbackRequests);
  expect(row?.status).toBe("scheduled");
  expect(row?.claimedAt).toBeNull();
  expect(row?.messageSid).toBeNull();
});

test("the cron route requires the bearer secret", async () => {
  setDatabaseForTests(db);
  process.env.CRON_SECRET = "cron-test-secret";
  delete process.env.SMS_LIVE_SENDING;
  const denied = await GET(new Request("http://localhost:3000/api/cron/send-feedback"));
  expect(denied.status).toBe(401);
  const allowed = await GET(
    new Request("http://localhost:3000/api/cron/send-feedback", {
      headers: { authorization: "Bearer cron-test-secret" },
    }),
  );
  expect(allowed.status).toBe(200);
  expect(await allowed.json()).toEqual({ sent: 0, skipped: 0, deferred: 0, failed: 0 });
});
