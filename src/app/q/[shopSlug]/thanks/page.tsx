import { notFound } from "next/navigation";
import { ThanksScreen } from "../../../../components/thanks-screen";
import { getDb } from "../../../../db/client";
import { loadThankYouForShopSlug } from "../../../../lib/feedback";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata = { robots: { index: false, follow: false } };

export default async function ShopQrThanksPage({
  params,
}: {
  params: Promise<{ shopSlug: string }>;
}) {
  const { shopSlug } = await params;
  const model = await loadThankYouForShopSlug(await getDb(), shopSlug);
  if (!model) notFound();
  return <ThanksScreen model={model} />;
}
