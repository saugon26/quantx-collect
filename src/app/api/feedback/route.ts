import { getDb } from "../../../db/client";
import { FeedbackError, submitFeedback } from "../../../lib/feedback";
import { isThemeTag } from "../../../lib/themes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOKEN_RE = /^[A-Za-z0-9_-]{43,128}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function redirect(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location } });
}

function formLocation(token: string | null, shopSlug: string | null, error: string): string | null {
  if (token && TOKEN_RE.test(token)) return `/f/${token}?error=${error}`;
  if (shopSlug && SLUG_RE.test(shopSlug)) return `/q/${shopSlug}?error=${error}`;
  return null;
}

export async function POST(request: Request) {
  const form = await request.formData();
  const tokenValue = form.get("token");
  const slugValue = form.get("shopSlug");
  const token = typeof tokenValue === "string" && tokenValue.trim() ? tokenValue.trim() : null;
  const shopSlug = typeof slugValue === "string" && slugValue.trim() ? slugValue.trim() : null;
  if ((token && shopSlug) || (!token && !shopSlug)) {
    return new Response("Bad request", { status: 400 });
  }
  if (token && !TOKEN_RE.test(token)) return new Response("Bad request", { status: 400 });
  if (shopSlug && !SLUG_RE.test(shopSlug)) return new Response("Bad request", { status: 400 });

  const ratingRaw = form.get("rating");
  const rating = typeof ratingRaw === "string" && /^[1-5]$/.test(ratingRaw) ? Number(ratingRaw) : null;
  if (rating == null) {
    const location = formLocation(token, shopSlug, "rating");
    return location ? redirect(location) : new Response("Bad request", { status: 400 });
  }

  const themes = form.getAll("themes").filter((value): value is string => typeof value === "string");
  if (themes.some((theme) => !isThemeTag(theme))) {
    const location = formLocation(token, shopSlug, "themes");
    return location ? redirect(location) : new Response("Bad request", { status: 400 });
  }

  const commentRaw = form.get("comment");
  const comment = typeof commentRaw === "string" ? commentRaw : "";
  if (comment.trim().length > 2000) {
    const location = formLocation(token, shopSlug, "comment");
    return location ? redirect(location) : new Response("Bad request", { status: 400 });
  }

  try {
    const result = await submitFeedback(await getDb(), {
      token,
      shopSlug,
      rating,
      comment,
      themes,
    });
    const location = result.token
      ? `/f/${result.token}/thanks`
      : `/q/${result.shopSlug}/thanks`;
    return redirect(location);
  } catch (error) {
    if (error instanceof FeedbackError && error.code === "not_found") {
      return new Response("Not found", { status: 404 });
    }
    if (error instanceof FeedbackError && error.code === "invalid") {
      const field = error.message.toLowerCase().includes("comment")
        ? "comment"
        : error.message.toLowerCase().includes("tag")
          ? "themes"
          : "rating";
      const location = formLocation(token, shopSlug, field);
      return location ? redirect(location) : new Response("Bad request", { status: 400 });
    }
    throw error;
  }
}
