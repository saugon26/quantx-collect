import { readFileSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { Database } from "../db/types";
import { reviews, shops } from "../db/schema";

export type SampleReviewFixture = {
  _note?: string;
  reviews: Array<{
    id: string;
    source: string;
    author: string | null;
    rating: number | null;
    expected_band?: string;
    text: string;
    expected_themes?: string[];
  }>;
};

/**
 * The fixture ships with rating: null. These are the only ratings the seed
 * writes, so tests are not inventing stars inside the owner-provided file.
 */
export const SAMPLE_REVIEW_TEST_RATINGS = {
  "sample-1": { rating: 5, createdAt: "2026-01-01T12:00:00.000Z" },
  "sample-2": { rating: 1, createdAt: "2026-01-02T12:00:00.000Z" },
  "sample-3": { rating: 2, createdAt: "2026-01-03T12:00:00.000Z" },
} as const;

export function sampleReviewsPath(): string {
  return path.join(process.cwd(), "fixtures", "sample_google_reviews.json");
}

export function readSampleReviews(file = sampleReviewsPath()): SampleReviewFixture {
  return JSON.parse(readFileSync(file, "utf8")) as SampleReviewFixture;
}

export async function seedSampleReviews(
  db: Database,
  input: { shopId: string; fixture?: SampleReviewFixture },
): Promise<{ insertedOrUpdated: number }> {
  const [shop] = await db.select({ id: shops.id }).from(shops).where(eq(shops.id, input.shopId));
  if (!shop) throw new Error(`Shop ${input.shopId} not found`);

  const fixture = input.fixture ?? readSampleReviews();
  let count = 0;
  for (const review of fixture.reviews) {
    if (review.rating !== null) {
      throw new Error(
        `Fixture review ${review.id} includes a rating. Leave it null and set the test rating in SAMPLE_REVIEW_TEST_RATINGS.`,
      );
    }
    if (review.source !== "google") {
      throw new Error(`Fixture review ${review.id} is not a google review`);
    }
    const explicit = SAMPLE_REVIEW_TEST_RATINGS[review.id as keyof typeof SAMPLE_REVIEW_TEST_RATINGS];
    if (!explicit) throw new Error(`No explicit test rating for fixture review ${review.id}`);

    await db
      .insert(reviews)
      .values({
        shopId: shop.id,
        source: "google",
        externalId: review.id,
        rating: explicit.rating,
        text: review.text,
        author: review.author,
        createdAt: new Date(explicit.createdAt),
      })
      .onConflictDoUpdate({
        target: [reviews.source, reviews.externalId],
        set: {
          shopId: shop.id,
          rating: explicit.rating,
          text: review.text,
          author: review.author,
          createdAt: new Date(explicit.createdAt),
        },
      });
    count += 1;
  }
  return { insertedOrUpdated: count };
}
