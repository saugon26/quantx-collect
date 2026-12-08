import { getDb } from "../../../../../db/client";
import { readEnv } from "../../../../../lib/env";
import { recordInboundSms } from "../../../../../lib/inbound";
import { normalizeUsPhone } from "../../../../../lib/phone";
import { emptyTwiml, validateTwilioSignature } from "../../../../../lib/twilio-signature";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const env = readEnv();
  if (!env.TWILIO_AUTH_TOKEN) {
    return new Response("Twilio is not configured", { status: 503 });
  }

  const form = await request.formData();
  const params: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") params[key] = value;
  }

  const valid = validateTwilioSignature({
    authToken: env.TWILIO_AUTH_TOKEN,
    signature: request.headers.get("x-twilio-signature"),
    url: `${env.APP_BASE_URL}/api/webhooks/twilio/inbound`,
    params,
  });
  if (!valid) return new Response("Invalid signature", { status: 403 });

  const phone = normalizeUsPhone(params.From ?? "");
  if (!phone) return new Response("Invalid From number", { status: 400 });

  const result = await recordInboundSms(await getDb(), {
    phoneE164: phone,
    body: params.Body ?? "",
    optOutType: params.OptOutType ?? null,
  });
  console.info(JSON.stringify({ event: "twilio_inbound", action: result.action, updated: result.updated }));
  return emptyTwiml();
}
