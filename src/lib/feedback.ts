import { and, eq } from "drizzle-orm";
import type { Database } from "../db/types";
import {
  alerts,
  feedbackRequests,
  feedbackResponseThemes,
  feedbackResponses,
  shops,
} from "../db/schema";
import { isThemeTag, type ThemeTag } from "./themes";

export class FeedbackError extends Error {
  readonly code: "not_found" | "invalid";

  constructor(code: "not_found" | "invalid", message: string) {
    super(message);
    this.name = "FeedbackError";
    this.code = code;
  }
}

/** The thank-you page is built from this and nothing else. It has no rating. */
export type ThankYouModel = {
  shopName: string;
  googleReviewUrl: string | null;
};

export type AlertDelivery = {
  deliver(alert: {
    id: string;
    shopId: string;
    kind: string;
    severity: string;
    ref: string;
  }): Promise<void>;
};

export const stubAlertDelivery: AlertDelivery = {
  async deliver(alert) {
    console.info(
      JSON.stringify({
        event: "alert_delivery_stub",
        alertId: alert.id,
        kind: alert.kind,
        severity: alert.severity,
      }),
    );
  },
};

export function severityForRating(rating: number): "critical" | "warning" | null {
  if (rating === 1) return "critical";
  if (rating === 2 || rating === 3) return "warning";
  return null;
}

export type SubmitFeedbackInput = {
  token?: string | null;
  shopSlug?: string | null;
  rating: number;
  comment?: string | null;
  themes?: string[] | null;
  alertDelivery?: AlertDelivery;
};

export type SubmitFeedbackResult = ThankYouModel & {
  responseId: string;
  shopSlug: string;
  token: string | null;
  created: boolean;
};

function isUniqueViolation(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    if ((current as { code?: string }).code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

function cleanComment(comment: string | null | undefined): string | null {
  if (comment == null) return null;
  const trimmed = comment.trim();
  if (!trimmed) return null;
  if (trimmed.length > 2000) {
    throw new FeedbackError("invalid", "Keep the comment under 2,000 characters.");
  }
  return trimmed;
}

function cleanThemes(themes: string[] | null | undefined): ThemeTag[] {
  const unique = [...new Set(themes ?? [])];
  for (const theme of unique) {
    if (!isThemeTag(theme)) throw new FeedbackError("invalid", "Those tags are not recognized.");
  }
  return unique as ThemeTag[];
}

export async function loadThankYouForToken(
  db: Database,
  token: string,
): Promise<ThankYouModel | null> {
  const [row] = await db
    .select({
      shopName: shops.name,
      googleReviewUrl: shops.googleReviewUrl,
    })
    .from(feedbackRequests)
    .innerJoin(shops, eq(shops.id, feedbackRequests.shopId))
    .where(eq(feedbackRequests.token, token));
  return row ?? null;
}

export async function loadThankYouForShopSlug(
  db: Database,
  slug: string,
): Promise<ThankYouModel | null> {
  const [row] = await db
    .select({
      shopName: shops.name,
      googleReviewUrl: shops.googleReviewUrl,
    })
    .from(shops)
    .where(eq(shops.slug, slug));
  return row ?? null;
}

async function insertResponse(
  tx: Database,
  input: {
    shopId: string;
    feedbackRequestId: string | null;
    rating: number;
    comment: string | null;
    themes: ThemeTag[];
  },
): Promise<{ responseId: string; alert: Parameters<AlertDelivery["deliver"]>[0] | null }> {
  const [response] = await tx
    .insert(feedbackResponses)
    .values({
      shopId: input.shopId,
      feedbackRequestId: input.feedbackRequestId,
      rating: input.rating,
      comment: input.comment,
    })
    .returning({ id: feedbackResponses.id });
  if (!response) throw new Error("Feedback response insert did not return a row");

  if (input.themes.length > 0) {
    await tx.insert(feedbackResponseThemes).values(
      input.themes.map((theme) => ({ responseId: response.id, theme })),
    );
  }

  const severity = severityForRating(input.rating);
  if (!severity) return { responseId: response.id, alert: null };

  const [alert] = await tx
    .insert(alerts)
    .values({
      shopId: input.shopId,
      kind: "low_feedback_rating",
      ref: response.id,
      severity,
    })
    .onConflictDoNothing({ target: [alerts.shopId, alerts.kind, alerts.ref] })
    .returning({
      id: alerts.id,
      shopId: alerts.shopId,
      kind: alerts.kind,
      severity: alerts.severity,
      ref: alerts.ref,
    });

  return { responseId: response.id, alert: alert ?? null };
}

export async function submitFeedback(
  db: Database,
  input: SubmitFeedbackInput,
): Promise<SubmitFeedbackResult> {
  const token = input.token?.trim() || null;
  const shopSlug = input.shopSlug?.trim() || null;
  if ((token && shopSlug) || (!token && !shopSlug)) {
    throw new FeedbackError("invalid", "Feedback needs a request link or a shop code.");
  }
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw new FeedbackError("invalid", "Choose a rating from 1 to 5.");
  }
  const comment = cleanComment(input.comment);
  const themes = cleanThemes(input.themes);
  const delivery = input.alertDelivery ?? stubAlertDelivery;

  try {
    const outcome = await db.transaction(async (tx) => {
      const executor = tx as Database;
      if (token) {
        const [request] = await executor
          .select()
          .from(feedbackRequests)
          .where(eq(feedbackRequests.token, token))
          .for("update");
        if (!request) throw new FeedbackError("not_found", "Feedback link not found");

        const [shop] = await executor
          .select()
          .from(shops)
          .where(eq(shops.id, request.shopId));
        if (!shop) throw new FeedbackError("not_found", "Shop not found");

        const [existing] = await executor
          .select({ id: feedbackResponses.id })
          .from(feedbackResponses)
          .where(eq(feedbackResponses.feedbackRequestId, request.id));
        if (existing) {
          return {
            responseId: existing.id,
            shopName: shop.name,
            shopSlug: shop.slug,
            googleReviewUrl: shop.googleReviewUrl,
            token,
            created: false,
            alert: null,
          };
        }

        const inserted = await insertResponse(executor, {
          shopId: shop.id,
          feedbackRequestId: request.id,
          rating: input.rating,
          comment,
          themes,
        });
        return {
          responseId: inserted.responseId,
          shopName: shop.name,
          shopSlug: shop.slug,
          googleReviewUrl: shop.googleReviewUrl,
          token,
          created: true,
          alert: inserted.alert,
        };
      }

      const [shop] = await executor.select().from(shops).where(eq(shops.slug, shopSlug!));
      if (!shop) throw new FeedbackError("not_found", "Shop not found");
      const inserted = await insertResponse(executor, {
        shopId: shop.id,
        feedbackRequestId: null,
        rating: input.rating,
        comment,
        themes,
      });
      return {
        responseId: inserted.responseId,
        shopName: shop.name,
        shopSlug: shop.slug,
        googleReviewUrl: shop.googleReviewUrl,
        token: null,
        created: true,
        alert: inserted.alert,
      };
    });

    if (outcome.alert) {
      try {
        await delivery.deliver(outcome.alert);
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "alert_delivery_failed",
            alertId: outcome.alert.id,
            message: error instanceof Error ? error.message : "unknown error",
          }),
        );
      }
    }

    return {
      responseId: outcome.responseId,
      shopName: outcome.shopName,
      shopSlug: outcome.shopSlug,
      googleReviewUrl: outcome.googleReviewUrl,
      token: outcome.token,
      created: outcome.created,
    };
  } catch (error) {
    if (token && isUniqueViolation(error)) {
      const [request] = await db
        .select({
          responseId: feedbackResponses.id,
          shopName: shops.name,
          shopSlug: shops.slug,
          googleReviewUrl: shops.googleReviewUrl,
        })
        .from(feedbackRequests)
        .innerJoin(shops, eq(shops.id, feedbackRequests.shopId))
        .innerJoin(
          feedbackResponses,
          eq(feedbackResponses.feedbackRequestId, feedbackRequests.id),
        )
        .where(eq(feedbackRequests.token, token));
      if (request?.responseId) {
        return {
          responseId: request.responseId,
          shopName: request.shopName,
          shopSlug: request.shopSlug,
          googleReviewUrl: request.googleReviewUrl,
          token,
          created: false,
        };
      }
    }
    throw error;
  }
}

export async function responseThemes(db: Database, responseId: string): Promise<ThemeTag[]> {
  const rows = await db
    .select({ theme: feedbackResponseThemes.theme })
    .from(feedbackResponseThemes)
    .where(eq(feedbackResponseThemes.responseId, responseId));
  return rows.map((row) => row.theme);
}

export async function alertsForShop(db: Database, shopId: string) {
  return db.select().from(alerts).where(and(eq(alerts.shopId, shopId)));
}
