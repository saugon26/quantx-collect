import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { FeedbackForm } from "../../../components/feedback-form";
import { ThanksScreen } from "../../../components/thanks-screen";
import { getDb } from "../../../db/client";
import { feedbackRequests, feedbackResponses, repairOrders, shops } from "../../../db/schema";
import { loadThankYouForToken } from "../../../lib/feedback";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata = { robots: { index: false, follow: false } };

const FORM_ERRORS: Record<string, string> = {
  rating: "Choose a rating from 1 to 5.",
  comment: "Keep the comment under 2,000 characters.",
  themes: "Those tags are not recognized.",
};

export default async function FeedbackTokenPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const db = await getDb();
  const [row] = await db
    .select({
      shopName: shops.name,
      serviceDescription: repairOrders.serviceDescription,
      responseId: feedbackResponses.id,
    })
    .from(feedbackRequests)
    .innerJoin(shops, eq(shops.id, feedbackRequests.shopId))
    .innerJoin(repairOrders, eq(repairOrders.id, feedbackRequests.repairOrderId))
    .leftJoin(feedbackResponses, eq(feedbackResponses.feedbackRequestId, feedbackRequests.id))
    .where(eq(feedbackRequests.token, token));
  if (!row) notFound();

  if (row.responseId) {
    const model = await loadThankYouForToken(db, token);
    if (!model) notFound();
    return <ThanksScreen model={model} />;
  }

  return (
    <main className="wrap">
      <FeedbackForm
        shopName={row.shopName}
        serviceDescription={row.serviceDescription}
        token={token}
        error={query.error ? FORM_ERRORS[query.error] : undefined}
      />
    </main>
  );
}
