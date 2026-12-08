import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/client";
import { customers, repairOrders, shops } from "../src/db/schema";
import { readEnv } from "../src/lib/env";
import { loadEnvFiles } from "./load-env";
import { markRepairOrderPickedUp } from "../src/lib/pickup";
import { assertTimeZone } from "../src/lib/quiet-hours";
import { seedSampleReviews } from "../src/lib/seed-reviews";

async function main() {
loadEnvFiles();

if (process.env.NODE_ENV === "production" || (process.env.SMS_LIVE_SENDING ?? "").trim() === "true") {
  console.error("Refusing to run the demo seed in production or with live SMS enabled.");
  process.exit(1);
}

const env = readEnv();
assertTimeZone("America/Chicago");

const db = await getDb();
try {
  const [shop] = await db
    .insert(shops)
    .values({
      name: "Riverside Auto Repair",
      slug: "riverside",
      timezone: "America/Chicago",
      quietHoursStart: "21:00:00",
      quietHoursEnd: "08:00:00",
      googleReviewUrl: "https://search.google.com/local/writereview?placeid=ChIJdemoRiversideAuto",
      ownerContact: "+15555550100",
    })
    .onConflictDoUpdate({
      target: shops.slug,
      set: { name: "Riverside Auto Repair" },
    })
    .returning();
  if (!shop) throw new Error("Demo shop was not saved");

  const people = [
    {
      name: "Jane Cole",
      phoneE164: "+15555550111",
      consent: true,
      externalId: "demo-brake",
      service: "brake job",
      pickedUp: true,
    },
    {
      name: "Sam Ng",
      phoneE164: "+15555550112",
      consent: true,
      externalId: "demo-oil",
      service: "oil change",
      pickedUp: true,
    },
    {
      name: "Alex Rivera",
      phoneE164: "+15555550113",
      consent: true,
      externalId: "demo-tires",
      service: "tire rotation",
      pickedUp: false,
    },
  ] as const;

  const links: Record<string, string> = {
    qr: `${env.APP_BASE_URL}/q/${shop.slug}`,
    owner: `${env.APP_BASE_URL}/owner/pickup`,
  };

  for (const person of people) {
    await db
      .insert(customers)
      .values({
        shopId: shop.id,
        name: person.name,
        phoneE164: person.phoneE164,
        smsConsentAt: person.consent ? new Date("2026-06-01T15:00:00.000Z") : null,
        smsConsentSource: person.consent ? "verbal" : null,
      })
      .onConflictDoNothing({ target: [customers.shopId, customers.phoneE164] });

    const [customer] = await db
      .select()
      .from(customers)
      .where(and(eq(customers.shopId, shop.id), eq(customers.phoneE164, person.phoneE164)));
    if (!customer) throw new Error(`Missing demo customer ${person.name}`);

    await db
      .insert(repairOrders)
      .values({
        shopId: shop.id,
        customerId: customer.id,
        externalId: person.externalId,
        source: "manual",
        serviceDescription: person.service,
        completedAt: new Date("2026-06-15T15:00:00.000Z"),
      })
      .onConflictDoNothing({
        target: [repairOrders.shopId, repairOrders.source, repairOrders.externalId],
      });

    const [repairOrder] = await db
      .select()
      .from(repairOrders)
      .where(
        and(
          eq(repairOrders.shopId, shop.id),
          eq(repairOrders.source, "manual"),
          eq(repairOrders.externalId, person.externalId),
        ),
      );
    if (!repairOrder) throw new Error(`Missing demo repair order ${person.externalId}`);

    if (person.pickedUp) {
      const pickup = await markRepairOrderPickedUp(db, {
        repairOrderId: repairOrder.id,
        pickedUpAt: new Date("2026-06-15T16:00:00.000Z"),
        random: () => 0,
      });
      links[person.externalId] = `${env.APP_BASE_URL}/f/${pickup.token}`;
    }
  }

  const reviews = await seedSampleReviews(db, { shopId: shop.id });
  const file = path.join(process.cwd(), ".data", "demo-links.json");
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ shopId: shop.id, reviews: reviews.insertedOrUpdated, links }, null, 2));
  console.log(JSON.stringify({ shopId: shop.id, links }, null, 2));
} finally {
  await closeDb();
}
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
