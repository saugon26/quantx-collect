import { asc, eq } from "drizzle-orm";
import type { Database } from "../db/types";
import { shops } from "../db/schema";

export class ShopError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShopError";
  }
}

export async function listShops(db: Database) {
  return db
    .select()
    .from(shops)
    .orderBy(asc(shops.name));
}

export async function updateGoogleReviewUrl(
  db: Database,
  shopId: string,
  raw: string,
): Promise<void> {
  const url = raw.trim();
  if (url.length > 500 || (url !== "" && !/^https:\/\/\S+$/.test(url))) {
    throw new ShopError("Enter an https link, or leave the field blank.");
  }
  const updated = await db
    .update(shops)
    .set({ googleReviewUrl: url === "" ? null : url })
    .where(eq(shops.id, shopId))
    .returning({ id: shops.id });
  if (updated.length === 0) throw new ShopError("Shop not found.");
}
