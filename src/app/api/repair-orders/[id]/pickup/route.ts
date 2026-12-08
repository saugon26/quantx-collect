import { getDb } from "../../../../../db/client";
import { readEnv } from "../../../../../lib/env";
import { PickupError, markRepairOrderPickedUp } from "../../../../../lib/pickup";
import { bearerOk } from "../../../../../lib/secret";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const env = readEnv();
  if (!bearerOk(request, env.PICKUP_WEBHOOK_SECRET)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return Response.json({ error: "not_found" }, { status: 404 });
  }

  let pickedUpAt: Date | undefined;
  const raw = await request.text();
  if (raw.trim()) {
    try {
      const body = JSON.parse(raw) as { pickedUpAt?: unknown };
      if (body.pickedUpAt != null) {
        if (typeof body.pickedUpAt !== "string") {
          return Response.json({ error: "invalid_picked_up_at" }, { status: 400 });
        }
        pickedUpAt = new Date(body.pickedUpAt);
        if (Number.isNaN(pickedUpAt.getTime())) {
          return Response.json({ error: "invalid_picked_up_at" }, { status: 400 });
        }
      }
    } catch {
      return Response.json({ error: "invalid_json" }, { status: 400 });
    }
  }

  try {
    const result = await markRepairOrderPickedUp(await getDb(), {
      repairOrderId: id,
      pickedUpAt,
    });
    return Response.json({
      repairOrderId: result.repairOrderId,
      feedbackRequestId: result.feedbackRequestId,
      created: result.created,
      scheduledSendAt: result.scheduledSendAt,
      delivery: result.delivery,
    });
  } catch (error) {
    if (error instanceof PickupError && error.code === "not_found") {
      return Response.json({ error: "not_found" }, { status: 404 });
    }
    throw error;
  }
}
