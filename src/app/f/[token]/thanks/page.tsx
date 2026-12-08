import { notFound } from "next/navigation";
import { ThanksScreen } from "../../../../components/thanks-screen";
import { getDb } from "../../../../db/client";
import { loadThankYouForToken } from "../../../../lib/feedback";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata = { robots: { index: false, follow: false } };

export default async function FeedbackThanksPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const model = await loadThankYouForToken(await getDb(), token);
  if (!model) notFound();
  return <ThanksScreen model={model} />;
}
