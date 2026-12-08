import { and, asc, eq, lte } from "drizzle-orm";
import type { Database } from "../db/types";
import { customers, feedbackRequests, repairOrders, shops } from "../db/schema";
import { quietHoursStatus } from "./quiet-hours";
import type { SmsSender } from "./sender";
import { feedbackLink, feedbackSmsBody } from "./sms";

export type SendDueResult = {
  sent: number;
  skipped: number;
  deferred: number;
  failed: number;
};

/**
 * Claim a due row (status scheduled -> sending) before calling the sender.
 * A second cron sees sending or sent and does not send again.
 * A thrown send releases the claim so a later cron can retry. A crash after
 * the provider accepts the message and before we store the sid can still
 * double-send; overlapping crons cannot.
 */
export async function sendDueFeedback(
  db: Database,
  input: {
    sender: SmsSender;
    appBaseUrl: string;
    now?: Date;
    limit?: number;
  },
): Promise<SendDueResult> {
  const now = input.now ?? new Date();
  const due = await db
    .select({ id: feedbackRequests.id })
    .from(feedbackRequests)
    .where(and(eq(feedbackRequests.status, "scheduled"), lte(feedbackRequests.scheduledSendAt, now)))
    .orderBy(asc(feedbackRequests.scheduledSendAt))
    .limit(input.limit ?? 50);

  const result: SendDueResult = { sent: 0, skipped: 0, deferred: 0, failed: 0 };

  for (const candidate of due) {
  try {
    const decision = await db.transaction(async (tx) => {
      const executor = tx as Database;
      const [locked] = await executor
        .select()
        .from(feedbackRequests)
        .where(eq(feedbackRequests.id, candidate.id))
        .for("update");
      if (!locked || locked.status !== "scheduled") return { type: "lost" as const };

      const [repairOrder] = await executor
        .select()
        .from(repairOrders)
        .where(eq(repairOrders.id, locked.repairOrderId));
      if (!repairOrder) {
        throw new Error(`Feedback request ${locked.id} is missing its repair order`);
      }
      const [customer] = await executor
        .select()
        .from(customers)
        .where(eq(customers.id, repairOrder.customerId))
        .for("update");
      const [shop] = await executor.select().from(shops).where(eq(shops.id, locked.shopId));
      if (!customer || !shop) {
        throw new Error(`Feedback request ${locked.id} is missing its shop or customer`);
      }

      if (customer.optedOutAt || !customer.smsConsentAt || !customer.smsConsentSource) {
        const skipReason = customer.optedOutAt ? "opted_out" : "no_consent";
        const updated = await executor
          .update(feedbackRequests)
          .set({ status: "skipped", skipReason })
          .where(and(eq(feedbackRequests.id, locked.id), eq(feedbackRequests.status, "scheduled")))
          .returning({ id: feedbackRequests.id });
        return updated.length === 0
          ? { type: "lost" as const }
          : { type: "skipped" as const };
      }

      const quiet = quietHoursStatus(now, {
        start: shop.quietHoursStart,
        end: shop.quietHoursEnd,
        timeZone: shop.timezone,
      });
      if (quiet.inQuietHours) {
        const updated = await executor
          .update(feedbackRequests)
          .set({ scheduledSendAt: quiet.resumeAt })
          .where(and(eq(feedbackRequests.id, locked.id), eq(feedbackRequests.status, "scheduled")))
          .returning({ id: feedbackRequests.id });
        return updated.length === 0
          ? { type: "lost" as const }
          : { type: "deferred" as const };
      }

      const claimed = await executor
        .update(feedbackRequests)
        .set({ status: "sending", claimedAt: now })
        .where(and(eq(feedbackRequests.id, locked.id), eq(feedbackRequests.status, "scheduled")))
        .returning({ id: feedbackRequests.id });
      if (claimed.length === 0) return { type: "lost" as const };

      return {
        type: "claimed" as const,
        to: customer.phoneE164,
        body: feedbackSmsBody({
          customerName: customer.name,
          shopName: shop.name,
          service: repairOrder.serviceDescription,
          link: feedbackLink(input.appBaseUrl, locked.token),
        }),
      };
    });

    if (decision.type === "skipped") {
      result.skipped += 1;
      continue;
    }
    if (decision.type === "deferred") {
      result.deferred += 1;
      continue;
    }
    if (decision.type !== "claimed") continue;

    try {
      const sent = await input.sender.send({ to: decision.to, body: decision.body });
      if (!sent.messageSid.trim()) throw new Error("Sender returned an empty message sid");
      await db
        .update(feedbackRequests)
        .set({
          status: "sent",
          sentAt: new Date(),
          messageSid: sent.messageSid,
        })
        .where(and(eq(feedbackRequests.id, candidate.id), eq(feedbackRequests.status, "sending")));
      result.sent += 1;
    } catch (error) {
      await db
        .update(feedbackRequests)
        .set({ status: "scheduled", claimedAt: null })
        .where(and(eq(feedbackRequests.id, candidate.id), eq(feedbackRequests.status, "sending")));
      result.failed += 1;
      console.error(
        JSON.stringify({
          event: "sms_send_failed",
          feedbackRequestId: candidate.id,
          message: error instanceof Error ? error.message : "unknown error",
        }),
      );
    }
  } catch (error) {
    result.failed += 1;
    console.error(
      JSON.stringify({
        event: "sms_send_failed",
        feedbackRequestId: candidate.id,
        message: error instanceof Error ? error.message : "unknown error",
      }),
    );
  }
  }

  return result;
}
