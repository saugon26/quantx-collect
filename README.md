# Collect

Private feedback for a small independent auto repair shop. This is the first slice of Collect, the customer feedback and Google review module of QuantX Insights.

A pickup creates one feedback request. A cron job texts a single link. The customer rates the visit on one screen with no login. Every rating then sees the same thank-you page and the same Google review link. Ratings of 1–3 are stored as an alert for the owner.

Out of scope here: pulling Google reviews, a dashboard, next-step suggestions, and Tekmetric or Shop-Ware sync.

## Local setup

Requires Node.js 22 or newer.

```bash
npm install
cp .env.example .env.local
npm test
npm run dev
npm run db:seed
```

`npm test` uses an in-memory Postgres (PGlite). It does not need Docker or a Neon account.

`npm run dev` applies migrations, then starts Next.js at [http://localhost:3000](http://localhost:3000). With `DATABASE_URL` empty, the app stores data in `.data/pglite`. Set `DATABASE_URL` when you want Neon or another Postgres.

`npm run db:seed` loads a demo shop, three repair orders, and the sample Google reviews. It prints feedback links and writes them to `.data/demo-links.json`. It refuses to run when `NODE_ENV=production` or `SMS_LIVE_SENDING=true`.

The demo owner password is the value of `OWNER_ACCESS_TOKEN` in `.env.example` (`dev-owner-token-change-me`). Change it before any deploy.

Open a printed link, or sign in at `/owner/login` and tap **Vehicle picked up**.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Production | Neon (or any Postgres) connection string. Leave empty locally to use the embedded database. |
| `PGLITE_DATA_DIR` | No | Embedded database directory. Defaults to `.data/pglite`. |
| `APP_BASE_URL` | Yes | Public origin with no trailing slash, such as `https://collect.example.com`. Feedback links and the Twilio signature check use it. |
| `SMS_LIVE_SENDING` | Yes | Live texts are sent only when this is exactly `true`. Any other value, including unset, logs the message and does not call Twilio. |
| `TWILIO_ACCOUNT_SID` | For live SMS and the inbound webhook | Twilio account SID. |
| `TWILIO_AUTH_TOKEN` | For live SMS and the inbound webhook | Used to send and to verify inbound webhook signatures. The webhook returns 503 until this is set. |
| `TWILIO_MESSAGING_SERVICE_SID` | For live SMS | Messaging Service SID (`MG…`). Sends do not use a raw From number. |
| `CRON_SECRET` | Yes in production | Vercel sends `Authorization: Bearer <CRON_SECRET>` to the cron route. The route rejects every call when this is unset. |
| `PICKUP_WEBHOOK_SECRET` | Yes if anything calls the webhook | Bearer token for `POST /api/repair-orders/:id/pickup`. |
| `OWNER_ACCESS_TOKEN` | Yes | Password for `/owner/login`. |

Copy `.env.example` to `.env.local` for local work. Next.js reads `.env.local`. The migrate and seed scripts read `.env` and then `.env.local`, and they do not override variables already set in the shell.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Migrate, then start the app. |
| `npm test` | Run the behavior tests. |
| `npm run typecheck` | Typecheck the app, scripts, and tests. |
| `npm run db:migrate` | Apply SQL migrations to `DATABASE_URL`, or to the local embedded database when that variable is empty. |
| `npm run db:generate` | Generate a new Drizzle migration after a schema change. |
| `npm run db:seed` | Local demo shop, open repair order, two feedback links, and sample reviews. |
| `npm run db:seed-reviews -- --shop-slug riverside` | Load `fixtures/sample_google_reviews.json` into an existing shop. The file keeps `rating: null`. The script writes explicit test ratings (5, 1, and 2). |

## Day to day, without shop software

1. Sign in at `/owner/login`.
2. If the car is already listed, tap **Vehicle picked up**.
3. If it is not listed, fill in the customer, mobile number, and what you did. Check the box only when they agreed to a text about this visit, then tap **Vehicle picked up**.
4. The page says whether a text will go out. No consent, or a previous STOP, means no text. The counter QR still works.
5. Tapping the same repair order again does not create a second text.
6. Print the counter address shown on that page (`/q/<shop-slug>`) as a QR code for the office. It opens the same form with no repair order.

Pickup webhook, for a later integration. Retries are safe:

```bash
curl -X POST "$APP_BASE_URL/api/repair-orders/<repair-order-uuid>/pickup" \
  -H "Authorization: Bearer $PICKUP_WEBHOOK_SECRET"
```

The scheduled text is pickup time plus a random 30–90 minutes. If that moment falls in the shop's quiet hours, the cron moves it to the end of quiet hours (the default demo window is 9pm–8am America/Chicago). The message is:

> Hi [Name], thanks for choosing [Shop]. How did everything go with your [service]? Tap for quick private feedback: [link]

Customers who have not agreed to texts, and customers who texted STOP, are marked skipped and are not sent. STOP / STOPALL / UNSUBSCRIBE / CANCEL / END / QUIT opt them out. START or UNSTOP clears the opt-out. HELP changes nothing. Twilio Advanced Opt-Out sends the reply text; this app only records the choice and returns an empty TwiML response.

Ratings 1–3 insert an `alert` row (`low_feedback_rating`). Nothing delivers that alert yet. `delivered_at` stays empty.

## What you do outside this repo

Do these before any customer is texted. Leave `SMS_LIVE_SENDING` unset or `false` until the last step.

1. **Twilio account.** Create one at [twilio.com](https://www.twilio.com). Put the Account SID and Auth Token in the environment.
2. **A US local number.** Buy a 10DLC number in that account. Toll-free and short codes are not the path this app is set up for.
3. **Messaging Service.** In Twilio, create a Messaging Service and add that number to its sender pool. Put the Messaging Service SID (`MG…`) in `TWILIO_MESSAGING_SERVICE_SID`. Do not configure a separate From number for this app.
4. **A2P 10DLC registration.** Register the shop's legal business (Brand) and a campaign before US carriers will deliver traffic. Use case: customer care. The campaign sample should match the message above. Describe opt-in as verbal or written agreement at pickup, which is the checkbox on the owner page (`sms_consent` stores the time and the source `verbal`). Opt-out is STOP. This registration is done in Twilio / The Campaign Registry, not in this codebase, and it often takes several days.
5. **Inbound webhook.** On the Messaging Service, set the incoming message webhook to `POST https://<your-domain>/api/webhooks/twilio/inbound`.
6. **Advanced Opt-Out.** Turn it on for that Messaging Service so Twilio sends the STOP and HELP replies. This app records the opt-out and does not send its own reply.
7. **Google review link.** In Google Business Profile, copy the "Ask for reviews" / write-review link (it looks like `https://search.google.com/local/writereview?placeid=…`). After you can sign in, paste it into **Google review link** on `/owner/pickup` and save. The thank-you page shows that link after every rating. Do not ask for a version that hides it after a low score. Google treats that as review gating and can suspend the profile.
8. **Neon database.** Create a project at [neon.tech](https://neon.tech), copy the pooled connection string (`sslmode=require` included) into `DATABASE_URL`, and run `npm run db:migrate` with that variable set.
9. **Vercel.** Import this repo. Set every variable in the table above. `APP_BASE_URL` must be the production origin. `vercel.json` schedules `GET /api/cron/send-feedback` every 5 minutes. Set `CRON_SECRET` to a long random string; Vercel sends it as a bearer token. Deploy, then run migrations against Neon if you did not already.
10. **Still do not send real texts.** Confirm `SMS_LIVE_SENDING` is not `true`. Watch the Vercel logs for `sms_dry_run` after a test pickup. When 10DLC shows approved and you have texted your own phone on purpose, set `SMS_LIVE_SENDING` to exactly `true` and redeploy.

Replace the demo `OWNER_ACCESS_TOKEN`, `CRON_SECRET`, and `PICKUP_WEBHOOK_SECRET` with long random strings before deploy. Do not run `npm run db:seed` against production.

## Data notes

- A customer either has both `sms_consent_at` and `sms_consent_source`, or neither. Opt-out is a separate timestamp and does not erase the original consent.
- A repair order's shop and its customer's shop are the same row. A feedback response is tied to that same shop, or to the shop alone for a QR submission.
- There is at most one feedback request per repair order, and at most one response per request.
- A request is `scheduled`, `sending` (claimed), `sent` (with a message id), or `skipped` (with a reason). Those fields cannot be combined any other way.
- Review rows are `source = google`. `rating` may be null when the stars were unknown. The sample fixture stays that way; the seed script is what writes 5, 1, and 2.
