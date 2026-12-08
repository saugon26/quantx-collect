import { getDb } from "../../../../db/client";
import { readEnv } from "../../../../lib/env";
import { bearerOk } from "../../../../lib/secret";
import { sendDueFeedback } from "../../../../lib/send-due";
import { createSmsSender } from "../../../../lib/sender";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: Request): Promise<Response> {
  const env = readEnv();
  if (!bearerOk(request, env.CRON_SECRET)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const result = await sendDueFeedback(await getDb(), {
    sender: createSmsSender(env),
    appBaseUrl: env.APP_BASE_URL,
  });
  console.info(JSON.stringify({ event: "feedback_cron", ...result }));
  return Response.json(result);
}

export function GET(request: Request) {
  return handle(request);
}

export function POST(request: Request) {
  return handle(request);
}
