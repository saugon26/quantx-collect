import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Database } from "../db/types";
import { customers, feedbackRequests, repairOrders, shops } from "../db/schema";
import { normalizeUsPhone } from "./phone";
import { newFeedbackToken } from "./token";

export class PickupError extends Error {
  readonly code: "not_found" | "invalid";

  constructor(code: "not_found" | "invalid", message: string) {
    super(message);
    this.name = "PickupError";
    this.code = code;
  }
}

export type DeliveryExpectation = "scheduled" | "no_consent" | "opted_out";

export type PickupResult = {
  repairOrderId: string;
  feedbackRequestId: string;
  created: boolean;
  scheduledSendAt: Date;
  token: string;
  delivery: DeliveryExpectation;
};

export function pickupDelayMinutes(random: () => number = Math.random): number {
  const minutes = 30 + Math.floor(random() * 61);
  if (minutes < 30 || minutes > 90) {
    throw new Error("Pickup delay must be an integer from 30 to 90");
  }
  return minutes;
}

function deliveryFor(customer: {
  smsConsentAt: Date | null;
  optedOutAt: Date | null;
}): DeliveryExpectation {
  if (customer.optedOutAt) return "opted_out";
  if (!customer.smsConsentAt) return "no_consent";
  return "scheduled";
}

async function markRepairOrderPickedUpOn(
  tx: Database,
  input: {
    repairOrderId: string;
    pickedUpAt?: Date;
    random?: () => number;
  },
): Promise<PickupResult> {
  const [repairOrder] = await tx
    .select()
    .from(repairOrders)
    .where(eq(repairOrders.id, input.repairOrderId))
    .for("update");
  if (!repairOrder) throw new PickupError("not_found", "Repair order not found");

  const pickupTime = repairOrder.pickedUpAt ?? input.pickedUpAt ?? new Date();
  if (!repairOrder.pickedUpAt) {
    await tx
      .update(repairOrders)
      .set({ pickedUpAt: pickupTime })
      .where(eq(repairOrders.id, repairOrder.id));
  }

  const [existing] = await tx
    .select()
    .from(feedbackRequests)
    .where(eq(feedbackRequests.repairOrderId, repairOrder.id));

  const [customer] = await tx
    .select({
      smsConsentAt: customers.smsConsentAt,
      optedOutAt: customers.optedOutAt,
    })
    .from(customers)
    .where(eq(customers.id, repairOrder.customerId));
  if (!customer) throw new PickupError("not_found", "Customer not found");

  if (existing) {
    return {
      repairOrderId: repairOrder.id,
      feedbackRequestId: existing.id,
      created: false,
      scheduledSendAt: existing.scheduledSendAt,
      token: existing.token,
      delivery: deliveryFor(customer),
    };
  }

  const delay = pickupDelayMinutes(input.random);
  const scheduledSendAt = new Date(pickupTime.getTime() + delay * 60_000);
  const token = newFeedbackToken();
  const inserted = await tx
    .insert(feedbackRequests)
    .values({
      repairOrderId: repairOrder.id,
      shopId: repairOrder.shopId,
      status: "scheduled",
      channel: "sms",
      scheduledSendAt,
      token,
    })
    .onConflictDoNothing({ target: feedbackRequests.repairOrderId })
    .returning();

  if (inserted.length === 0) {
    const [raced] = await tx
      .select()
      .from(feedbackRequests)
      .where(eq(feedbackRequests.repairOrderId, repairOrder.id));
    if (!raced) throw new Error("Pickup conflict did not return a feedback request");
    return {
      repairOrderId: repairOrder.id,
      feedbackRequestId: raced.id,
      created: false,
      scheduledSendAt: raced.scheduledSendAt,
      token: raced.token,
      delivery: deliveryFor(customer),
    };
  }

  const request = inserted[0];
  if (!request) throw new Error("Pickup insert did not return a row");
  return {
    repairOrderId: repairOrder.id,
    feedbackRequestId: request.id,
    created: true,
    scheduledSendAt: request.scheduledSendAt,
    token: request.token,
    delivery: deliveryFor(customer),
  };
}

export async function markRepairOrderPickedUp(
  db: Database,
  input: {
    repairOrderId: string;
    pickedUpAt?: Date;
    random?: () => number;
  },
): Promise<PickupResult> {
  return db.transaction(async (tx) => markRepairOrderPickedUpOn(tx as Database, input));
}

function requireTrimmed(value: string, min: number, max: number, message: string): string {
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) throw new PickupError("invalid", message);
  return trimmed;
}

export async function recordManualPickup(
  db: Database,
  input: {
    shopId: string;
    customerName: string;
    phone: string;
    serviceDescription: string;
    smsConsent: boolean;
    externalId?: string;
    pickedUpAt?: Date;
    random?: () => number;
    now?: Date;
  },
): Promise<PickupResult> {
  const customerName = requireTrimmed(input.customerName, 1, 120, "Enter the customer's name.");
  const serviceDescription = requireTrimmed(
    input.serviceDescription,
    1,
    200,
    "Enter a short description of the work.",
  );
  const phoneE164 = normalizeUsPhone(input.phone);
  if (!phoneE164) {
    throw new PickupError("invalid", "Enter a mobile number we can text.");
  }
  const externalId = input.externalId?.trim() || `manual_${randomUUID()}`;
  if (externalId.length < 1 || externalId.length > 128) {
    throw new PickupError("invalid", "That ticket number is too long.");
  }
  const now = input.now ?? input.pickedUpAt ?? new Date();

  return db.transaction(async (tx) => {
    const executor = tx as Database;
    const [shop] = await executor
      .select({ id: shops.id })
      .from(shops)
      .where(eq(shops.id, input.shopId));
    if (!shop) throw new PickupError("not_found", "Shop not found");

    await executor
      .insert(customers)
      .values({
        shopId: shop.id,
        name: customerName,
        phoneE164,
        smsConsentAt: input.smsConsent ? now : null,
        smsConsentSource: input.smsConsent ? "verbal" : null,
      })
      .onConflictDoNothing({
        target: [customers.shopId, customers.phoneE164],
      });

    const [existingCustomer] = await executor
      .select()
      .from(customers)
      .where(and(eq(customers.shopId, shop.id), eq(customers.phoneE164, phoneE164)));
    if (!existingCustomer) throw new Error("Customer insert did not resolve");

    if (existingCustomer.name !== customerName) {
      await executor
        .update(customers)
        .set({ name: customerName })
        .where(eq(customers.id, existingCustomer.id));
    }
    if (input.smsConsent && !existingCustomer.smsConsentAt && !existingCustomer.optedOutAt) {
      await executor
        .update(customers)
        .set({ smsConsentAt: now, smsConsentSource: "verbal" })
        .where(eq(customers.id, existingCustomer.id));
    }

    await executor
      .insert(repairOrders)
      .values({
        shopId: shop.id,
        customerId: existingCustomer.id,
        externalId,
        source: "manual",
        serviceDescription,
        completedAt: now,
      })
      .onConflictDoNothing({
        target: [repairOrders.shopId, repairOrders.source, repairOrders.externalId],
      });

    const [repairOrder] = await executor
      .select()
      .from(repairOrders)
      .where(
        and(
          eq(repairOrders.shopId, shop.id),
          eq(repairOrders.source, "manual"),
          eq(repairOrders.externalId, externalId),
        ),
      );
    if (!repairOrder) throw new Error("Repair order insert did not resolve");
    if (repairOrder.customerId !== existingCustomer.id) {
      throw new PickupError(
        "invalid",
        "That ticket number is already used for a different customer.",
      );
    }

    return markRepairOrderPickedUpOn(executor, {
      repairOrderId: repairOrder.id,
      pickedUpAt: input.pickedUpAt ?? now,
      random: input.random,
    });
  });
}

export async function listOpenRepairOrders(db: Database) {
  return db
    .select({
      id: repairOrders.id,
      serviceDescription: repairOrders.serviceDescription,
      completedAt: repairOrders.completedAt,
      customerName: customers.name,
      shopId: shops.id,
      shopName: shops.name,
    })
    .from(repairOrders)
    .innerJoin(customers, eq(customers.id, repairOrders.customerId))
    .innerJoin(shops, eq(shops.id, repairOrders.shopId))
    .where(isNull(repairOrders.pickedUpAt))
    .orderBy(asc(repairOrders.createdAt));
}
