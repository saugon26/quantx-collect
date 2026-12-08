import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "../../../db/client";
import { readEnv } from "../../../lib/env";
import { formatClockLabel } from "../../../lib/quiet-hours";
import { listOpenRepairOrders } from "../../../lib/pickup";
import { verifyOwnerSession } from "../../../lib/secret";
import { listShops } from "../../../lib/shops";
import { pickUpExisting, pickUpManual, saveReviewLink, signOutOwner } from "../actions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const RESULTS: Record<string, string> = {
  scheduled: "Pickup saved. We'll text them in about an hour, or after quiet hours.",
  no_consent: "Pickup saved. No text will be sent because texting was not agreed. The counter QR still works.",
  opted_out: "Pickup saved. They previously texted STOP, so we will not text them.",
};

const ERRORS: Record<string, string> = {
  name: "Enter the customer's name.",
  phone: "Enter a mobile number like (555) 555-0123.",
  service: "Enter a short description of the work.",
  ticket: "That ticket number is already used for someone else.",
  form: "That pickup could not be saved.",
  missing: "That repair order is no longer on the list.",
  "review-url": "The Google review link has to start with https://, or be blank.",
};

export default async function OwnerPickupPage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string; error?: string; saved?: string }>;
}) {
  const env = readEnv();
  if (!env.OWNER_ACCESS_TOKEN) redirect("/owner/login?error=config");
  const jar = await cookies();
  const session = jar.get("collect_owner")?.value ?? "";
  if (!verifyOwnerSession(session, env.OWNER_ACCESS_TOKEN)) redirect("/owner/login");

  const query = await searchParams;
  const db = await getDb();
  const [openOrders, shopList] = await Promise.all([listOpenRepairOrders(db), listShops(db)]);

  return (
    <main className="wrap wide">
      <article className="card">
        <p className="eyebrow">Collect</p>
        <h1>Vehicle picked up</h1>
        <p className="lede">
          One tap schedules a single feedback text. Doing it again does not send a second text.
        </p>
        {query.result && RESULTS[query.result] ? <p className="banner">{RESULTS[query.result]}</p> : null}
        {query.saved === "review-url" ? <p className="banner">Google review link saved.</p> : null}
        {query.error && ERRORS[query.error] ? <p className="banner warn">{ERRORS[query.error]}</p> : null}
        <form action={signOutOwner}>
          <button className="secondary" type="submit">
            Sign out
          </button>
        </form>
      </article>

      <article className="card">
        <h2>Waiting in the shop</h2>
        {openOrders.length === 0 ? (
          <p className="lede">Nothing is waiting. Use the form below when a car leaves and it is not already listed.</p>
        ) : (
          <div className="stack">
            {openOrders.map((order) => (
              <form key={order.id} className="row-card" action={pickUpExisting}>
                <input type="hidden" name="repairOrderId" value={order.id} />
                <h2>
                  {order.customerName} · {order.serviceDescription}
                </h2>
                <p>{order.shopName}</p>
                <button type="submit">Vehicle picked up</button>
              </form>
            ))}
          </div>
        )}
      </article>

      {shopList.map((shop) => (
        <article className="card" key={shop.id}>
          <h2>{shop.name}</h2>
          <p className="lede">
            Texts wait during quiet hours, {formatClockLabel(shop.quietHoursStart)}–
            {formatClockLabel(shop.quietHoursEnd)} ({shop.timezone}).
          </p>
          <p>
            Counter QR address:{" "}
            <a href={`/q/${shop.slug}`}>{env.APP_BASE_URL}/q/{shop.slug}</a>
          </p>
          <form action={pickUpManual}>
            <input type="hidden" name="shopId" value={shop.id} />
            <p className="field-label">Not in the list yet</p>
            <label className="field" htmlFor={`name-${shop.id}`}>
              Customer name
            </label>
            <input id={`name-${shop.id}`} name="customerName" type="text" required />
            <label className="field" htmlFor={`phone-${shop.id}`}>
              Mobile phone
            </label>
            <input id={`phone-${shop.id}`} name="phone" type="tel" inputMode="tel" required />
            <label className="field" htmlFor={`service-${shop.id}`}>
              What we did
            </label>
            <input id={`service-${shop.id}`} name="serviceDescription" type="text" required />
            <label className="check">
              <input type="checkbox" name="smsConsent" value="yes" />
              <span>They agreed we can text them about this visit.</span>
            </label>
            <button type="submit">Vehicle picked up</button>
          </form>
          <form action={saveReviewLink}>
            <input type="hidden" name="shopId" value={shop.id} />
            <label className="field" htmlFor={`review-${shop.id}`}>
              Google review link
            </label>
            <input
              id={`review-${shop.id}`}
              name="googleReviewUrl"
              type="url"
              placeholder="https://"
              defaultValue={shop.googleReviewUrl ?? ""}
            />
            <button className="secondary" type="submit">
              Save review link
            </button>
          </form>
        </article>
      ))}
    </main>
  );
}
