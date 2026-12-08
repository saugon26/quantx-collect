import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import type { PGlite } from "@electric-sql/pglite";
import { POST } from "../src/app/api/feedback/route";
import { setDatabaseForTests } from "../src/db/client";
import { alerts, feedbackResponses } from "../src/db/schema";
import type { Database } from "../src/db/types";
import { ThanksScreen } from "../src/components/thanks-screen";
import {
  loadThankYouForToken,
  responseThemes,
  submitFeedback,
  type ThankYouModel,
} from "../src/lib/feedback";
import { markRepairOrderPickedUp } from "../src/lib/pickup";
import {
  createCustomer,
  createRepairOrder,
  createShop,
  createTestDb,
  GOOGLE_REVIEW_URL,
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
});

afterAll(async () => {
  setDatabaseForTests(null);
  await client.close();
});

async function openRequest(service = "brake job") {
  const shop = await createShop(db, { slug: `shop-${Math.random().toString(36).slice(2, 10)}` });
  const customer = await createCustomer(db, shop.id);
  const repairOrder = await createRepairOrder(db, {
    shopId: shop.id,
    customerId: customer.id,
    service,
  });
  const pickup = await markRepairOrderPickedUp(db, {
    repairOrderId: repairOrder.id,
    pickedUpAt: new Date("2026-06-15T16:00:00.000Z"),
    random: () => 0,
  });
  return { shop, pickup };
}

function renderThanks(model: ThankYouModel): string {
  return renderToStaticMarkup(createElement(ThanksScreen, { model }));
}

async function postFeedback(fields: {
  token?: string;
  shopSlug?: string;
  rating: string;
  comment?: string;
  themes?: string[];
}) {
  const form = new FormData();
  if (fields.token) form.set("token", fields.token);
  if (fields.shopSlug) form.set("shopSlug", fields.shopSlug);
  form.set("rating", fields.rating);
  if (fields.comment) form.set("comment", fields.comment);
  for (const theme of fields.themes ?? []) form.append("themes", theme);
  return POST(new Request("http://localhost:3000/api/feedback", { method: "POST", body: form }));
}

test("form submit stores the rating, comment, and theme tags", async () => {
  const { pickup } = await openRequest();
  const response = await postFeedback({
    token: pickup.token,
    rating: "4",
    comment: "  Clear price, finished while I waited.  ",
    themes: ["pricing_clarity", "wait_time"],
  });
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe(`/f/${pickup.token}/thanks`);

  const rows = await db.select().from(feedbackResponses);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.rating).toBe(4);
  expect(rows[0]?.comment).toBe("Clear price, finished while I waited.");
  expect(await responseThemes(db, rows[0]!.id)).toEqual(
    expect.arrayContaining(["pricing_clarity", "wait_time"]),
  );
  expect(await db.select().from(alerts)).toHaveLength(0);
});

test("the post-submit page shows the identical review link for rating 1 and rating 5", async () => {
  const shop = await createShop(db, { slug: "same-shop" });
  const tokens: string[] = [];
  for (const service of ["brake job", "oil change"]) {
    const customer = await createCustomer(db, shop.id);
    const repairOrder = await createRepairOrder(db, {
      shopId: shop.id,
      customerId: customer.id,
      service,
    });
    const pickup = await markRepairOrderPickedUp(db, {
      repairOrderId: repairOrder.id,
      random: () => 0,
    });
    tokens.push(pickup.token);
  }

  const low = await postFeedback({ token: tokens[0]!, rating: "1", comment: "The repair did not hold." });
  const high = await postFeedback({ token: tokens[1]!, rating: "5", comment: "Excellent work." });
  expect(low.headers.get("location")).toBe(`/f/${tokens[0]}/thanks`);
  expect(high.headers.get("location")).toBe(`/f/${tokens[1]}/thanks`);
  expect(low.headers.get("location")).not.toContain("rating");
  expect(high.headers.get("location")).not.toContain("?");

  const lowModel = await loadThankYouForToken(db, tokens[0]!);
  const highModel = await loadThankYouForToken(db, tokens[1]!);
  expect(lowModel).toEqual(highModel);
  expect(Object.keys(lowModel ?? {}).sort()).toEqual(["googleReviewUrl", "shopName"]);
  expect(lowModel?.googleReviewUrl).toBe(GOOGLE_REVIEW_URL);

  const lowHtml = renderThanks(lowModel!);
  const highHtml = renderThanks(highModel!);
  expect(lowHtml).toBe(highHtml);
  expect(lowHtml).toContain(`href="${GOOGLE_REVIEW_URL}"`);
  expect(lowHtml).toContain("Leave a Google review");
  expect(lowHtml.match(/data-testid="google-review-link"/g)).toHaveLength(1);
  expect(lowHtml.toLowerCase()).not.toContain("rating");

  const tokenThanks = (await import("../src/app/f/[token]/thanks/page")).default;
  const renderedLow = renderToStaticMarkup(
    await tokenThanks({ params: Promise.resolve({ token: tokens[0]! }) }),
  );
  const renderedHigh = renderToStaticMarkup(
    await tokenThanks({ params: Promise.resolve({ token: tokens[1]! }) }),
  );
  expect(renderedLow).toBe(renderedHigh);
  expect(renderedLow).toContain(`href="${GOOGLE_REVIEW_URL}"`);

  const alertRows = await db.select().from(alerts);
  expect(alertRows).toHaveLength(1);
  expect(alertRows[0]?.severity).toBe("critical");
  expect(alertRows[0]?.kind).toBe("low_feedback_rating");
  const lowResponse = await db
    .select()
    .from(feedbackResponses)
    .where(eq(feedbackResponses.rating, 1));
  expect(alertRows[0]?.ref).toBe(lowResponse[0]?.id);
});

test("ratings of 3 alert the owner and ratings of 4 do not", async () => {
  const three = await openRequest();
  const four = await openRequest();
  await submitFeedback(db, { token: three.pickup.token, rating: 3, comment: "Long wait." });
  await submitFeedback(db, { token: four.pickup.token, rating: 4 });
  const rows = await db.select().from(alerts);
  expect(rows).toHaveLength(1);
  expect(rows[0]?.severity).toBe("warning");
});

test("a second submit does not create a second response or a second alert", async () => {
  const { pickup } = await openRequest();
  await submitFeedback(db, { token: pickup.token, rating: 2, themes: ["workmanship"] });
  const again = await submitFeedback(db, { token: pickup.token, rating: 5, themes: ["communication"] });
  expect(again.created).toBe(false);
  const responses = await db.select().from(feedbackResponses);
  expect(responses).toHaveLength(1);
  expect(responses[0]?.rating).toBe(2);
  expect(await db.select().from(alerts)).toHaveLength(1);
});

test("a shop QR submission stores a response without a repair order and uses the same thank-you", async () => {
  const shop = await createShop(db, { slug: "counter-shop" });
  const { pickup } = await (async () => {
    const customer = await createCustomer(db, shop.id);
    const repairOrder = await createRepairOrder(db, { shopId: shop.id, customerId: customer.id });
    return {
      pickup: await markRepairOrderPickedUp(db, { repairOrderId: repairOrder.id, random: () => 0 }),
    };
  })();

  const qr = await postFeedback({
    shopSlug: shop.slug,
    rating: "1",
    comment: "Paint did not match.",
    themes: ["workmanship", "pricing_clarity"],
  });
  expect(qr.status).toBe(303);
  expect(qr.headers.get("location")).toBe(`/q/${shop.slug}/thanks`);

  await postFeedback({ token: pickup.token, rating: "5" });

  const responses = await db.select().from(feedbackResponses);
  const qrRow = responses.find((row) => row.feedbackRequestId == null);
  expect(qrRow?.rating).toBe(1);
  expect(qrRow?.shopId).toBe(shop.id);
  expect(await responseThemes(db, qrRow!.id)).toEqual(
    expect.arrayContaining(["workmanship", "pricing_clarity"]),
  );

  const qrThanks = (await import("../src/app/q/[shopSlug]/thanks/page")).default;
  const tokenThanks = (await import("../src/app/f/[token]/thanks/page")).default;
  const qrHtml = renderToStaticMarkup(
    await qrThanks({ params: Promise.resolve({ shopSlug: shop.slug }) }),
  );
  const tokenHtml = renderToStaticMarkup(
    await tokenThanks({ params: Promise.resolve({ token: pickup.token }) }),
  );
  expect(qrHtml).toBe(tokenHtml);
  expect(qrHtml).toContain(`href="${GOOGLE_REVIEW_URL}"`);

  const alertRows = await db.select().from(alerts);
  expect(alertRows).toHaveLength(1);
  expect(alertRows[0]?.ref).toBe(qrRow?.id);
  expect(alertRows[0]?.deliveredAt).toBeNull();
});
