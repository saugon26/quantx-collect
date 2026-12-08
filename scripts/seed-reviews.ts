import { eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/client";
import { shops } from "../src/db/schema";
import { loadEnvFiles } from "./load-env";
import { seedSampleReviews } from "../src/lib/seed-reviews";

async function main() {
  loadEnvFiles();

  const flag = process.argv.indexOf("--shop-slug");
  const slug = flag === -1 ? "riverside" : process.argv[flag + 1];
  if (!slug) {
    console.error("Usage: npm run db:seed-reviews -- --shop-slug riverside");
    process.exit(1);
  }

  const db = await getDb();
  try {
    const [shop] = await db.select().from(shops).where(eq(shops.slug, slug));
    if (!shop) {
      console.error(`No shop with slug "${slug}". Create the shop first, or run npm run db:seed.`);
      process.exit(1);
    }
    const result = await seedSampleReviews(db, { shopId: shop.id });
    console.log(`Loaded ${result.insertedOrUpdated} sample Google reviews into ${shop.name}.`);
  } finally {
    await closeDb();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
