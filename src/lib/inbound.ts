import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { Database } from "../db/types";
import { customers } from "../db/schema";

const STOP_BODIES = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"]);
const START_BODIES = new Set(["START", "UNSTOP"]);

export type InboundAction = "opt_out" | "opt_in" | "help" | "ignore";

export function classifyInbound(input: {
  body: string;
  optOutType?: string | null;
}): InboundAction {
  const opt = (input.optOutType ?? "").trim().toUpperCase();
  const body = input.body.trim().toUpperCase();
  if (opt === "STOP" || (opt !== "START" && opt !== "HELP" && STOP_BODIES.has(body))) {
    return "opt_out";
  }
  if (opt === "START" || (opt === "" && START_BODIES.has(body))) return "opt_in";
  if (opt === "HELP" || body === "HELP") return "help";
  return "ignore";
}

export async function recordInboundSms(
  db: Database,
  input: {
    phoneE164: string;
    body: string;
    optOutType?: string | null;
    now?: Date;
  },
): Promise<{ action: InboundAction; updated: number }> {
  const action = classifyInbound(input);
  const now = input.now ?? new Date();
  if (action === "opt_out") {
    const rows = await db
      .update(customers)
      .set({ optedOutAt: now })
      .where(and(eq(customers.phoneE164, input.phoneE164), isNull(customers.optedOutAt)))
      .returning({ id: customers.id });
    return { action, updated: rows.length };
  }
  if (action === "opt_in") {
    const rows = await db
      .update(customers)
      .set({ optedOutAt: null })
      .where(and(eq(customers.phoneE164, input.phoneE164), isNotNull(customers.optedOutAt)))
      .returning({ id: customers.id });
    return { action, updated: rows.length };
  }
  return { action, updated: 0 };
}
