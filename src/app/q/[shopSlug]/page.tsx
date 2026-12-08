import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { FeedbackForm } from "../../../components/feedback-form";
import { getDb } from "../../../db/client";
import { shops } from "../../../db/schema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata = { robots: { index: false, follow: false } };

const FORM_ERRORS: Record<string, string> = {
  rating: "Choose a rating from 1 to 5.",
  comment: "Keep the comment under 2,000 characters.",
  themes: "Those tags are not recognized.",
};

export default async function ShopQrPage({
  params,
  searchParams,
}: {
  params: Promise<{ shopSlug: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { shopSlug } = await params;
  const query = await searchParams;
  const [shop] = await (await getDb())
    .select({ name: shops.name, slug: shops.slug })
    .from(shops)
    .where(eq(shops.slug, shopSlug));
  if (!shop) notFound();

  return (
    <main className="wrap">
      <FeedbackForm
        shopName={shop.name}
        shopSlug={shop.slug}
        error={query.error ? FORM_ERRORS[query.error] : undefined}
      />
    </main>
  );
}
