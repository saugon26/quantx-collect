"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "../../db/client";
import { readEnv } from "../../lib/env";
import { PickupError, markRepairOrderPickedUp, recordManualPickup } from "../../lib/pickup";
import { safeEqual, signOwnerSession, verifyOwnerSession } from "../../lib/secret";
import { ShopError, updateGoogleReviewUrl } from "../../lib/shops";

async function requireOwner(): Promise<void> {
  const env = readEnv();
  if (!env.OWNER_ACCESS_TOKEN) redirect("/owner/login?error=config");
  const jar = await cookies();
  const session = jar.get("collect_owner")?.value ?? "";
  if (!verifyOwnerSession(session, env.OWNER_ACCESS_TOKEN)) redirect("/owner/login");
}

export async function signInOwner(formData: FormData) {
  const env = readEnv();
  const token = String(formData.get("token") ?? "");
  if (!env.OWNER_ACCESS_TOKEN || !safeEqual(token, env.OWNER_ACCESS_TOKEN)) {
    redirect("/owner/login?error=1");
  }
  const jar = await cookies();
  jar.set("collect_owner", signOwnerSession(env.OWNER_ACCESS_TOKEN), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  redirect("/owner/pickup");
}

export async function signOutOwner() {
  const jar = await cookies();
  jar.delete("collect_owner");
  redirect("/owner/login");
}

function pickupErrorCode(error: PickupError): string {
  const message = error.message.toLowerCase();
  if (message.includes("name")) return "name";
  if (message.includes("mobile") || message.includes("number")) return "phone";
  if (message.includes("work") || message.includes("description")) return "service";
  if (message.includes("ticket")) return "ticket";
  return "form";
}

export async function pickUpExisting(formData: FormData) {
  await requireOwner();
  const repairOrderId = String(formData.get("repairOrderId") ?? "");
  try {
    const result = await markRepairOrderPickedUp(await getDb(), { repairOrderId });
    redirect(`/owner/pickup?result=${result.delivery}`);
  } catch (error) {
    if (error instanceof PickupError) {
      redirect(`/owner/pickup?error=${error.code === "not_found" ? "missing" : "form"}`);
    }
    throw error;
  }
}

export async function pickUpManual(formData: FormData) {
  await requireOwner();
  const shopId = String(formData.get("shopId") ?? "");
  try {
    const result = await recordManualPickup(await getDb(), {
      shopId,
      customerName: String(formData.get("customerName") ?? ""),
      phone: String(formData.get("phone") ?? ""),
      serviceDescription: String(formData.get("serviceDescription") ?? ""),
      smsConsent: formData.get("smsConsent") === "yes",
    });
    redirect(`/owner/pickup?result=${result.delivery}`);
  } catch (error) {
    if (error instanceof PickupError) {
      redirect(`/owner/pickup?error=${pickupErrorCode(error)}`);
    }
    throw error;
  }
}

export async function saveReviewLink(formData: FormData) {
  await requireOwner();
  const shopId = String(formData.get("shopId") ?? "");
  try {
    await updateGoogleReviewUrl(await getDb(), shopId, String(formData.get("googleReviewUrl") ?? ""));
  } catch (error) {
    if (error instanceof ShopError) redirect("/owner/pickup?error=review-url");
    throw error;
  }
  redirect("/owner/pickup?saved=review-url");
}
