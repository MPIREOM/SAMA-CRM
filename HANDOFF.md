# HANDOFF — Sama Hotel direct-booking website + back-office

_Built 7–8 September 2026 on top of the existing SAMA CRM. Read this first, then `docs/qa-report.md` and `DECISIONS.md`._

## 1. Where things are

| | URL | Notes |
|---|---|---|
| Guest site (EN) | `https://sama-crm.vercel.app/en` → `https://www.samahotel.net/en` once Section 6 is done | `/` redirects to `/en` or `/ar` by browser language |
| Guest site (AR) | `…/ar` | Full RTL |
| Staff back-office | `https://sama-crm.vercel.app/login` → `/dashboard` | Same login as the CRM. Your existing `super_admin` account works; `reservation_desk` users see a reduced menu |
| Supabase project | `sama-crm` (`vsxesrhoovabgsmvodvh`) | Migrations `0005`–`0010` are **already applied** |
| Code | GitHub `MPIREOM/SAMA-CRM` | Production branch is `claude/hotel-crm-nextjs-obex8g` (Vercel deploys it); work arrives by pull request from `claude/*` branches |

**Deployment status:** see section 9 — the branch could not be pushed from the build sandbox (repository not authorised for push). Everything else is ready.

## 2. What works end-to-end

- **Guest journey** (EN + AR, phone-first): home → availability → results with itemised taxes → one-screen booking form (name, WhatsApp number, bed; meals, email, requests and promo code folded; cancellation policy, total and "pay at the hotel" in view) → confirmation page with add-to-calendar (.ics), WhatsApp/phone links → manage page with self-service cancellation inside the 48-hour policy.
- **Booking engine (Postgres):** per-night availability across 60 rooms, rate plans (seasonal / weekend / min-stay / priority), stop-sell, blocks, itemised OMR pricing (service 8 %, tourism 4 %, VAT 5 %, 3-decimal rounding), promo codes (`SAMA10`), double-booking protection with a per-room-type lock, booking references `SAMA-YY-XXXXXX`.
- **CRM integration:** every booking creates/updates the guest in CRM `contacts` and mirrors into CRM `bookings` (same reference), so the WhatsApp inbox, birthday and win-back automations keep working. Guest messages appear in the inbox thread.
- **Messaging:** confirmation (immediately), pre-arrival guide (3 days before, 10:00), post-stay review (1 day after check-out, 11:00) — by **email (Resend)** and **WhatsApp (Meta templates)** in the guest's language; retries with back-off; delivery receipts from Meta update the log; global on/off per channel; "send me a test" in `/messaging`.
- **Add-ons (8 Sept):** guests can add **APEX Zipline** (OMR 5 per rider for hotel guests) and **4WD transfers** up from / down to the Birkat Al Mouz checkpoint (OMR 15 per car each way, up to 4 guests) on the review step; lines appear in the quote, confirmation, manage page and emails; staff see them on the reservation (with Confirm / Done / Cancel), on the dashboard arrivals ("4WD pickup"), in the list filter and in the CSV. Catalogue managed in `/addons` (prices, texts, active). Dedicated page `/en/apex-zipline` and a "Two things worth booking with your room" section on the home page.
- **Back-office:** dashboard (arrivals, departures, in-house, occupancy), tape-chart calendar (rooms × nights, click to book/block, assign/move rooms), reservations list + detail (edit, change dates with re-check, check-in/out, no-show, cancel, resend confirmation, message timeline), walk-in/phone bookings, rooms & room types (incl. photo upload), rates (base rates, plans, month grid, bulk set, stop-sell), blocks, messaging queue + log + previews, settings (taxes, times, cancellation text, contacts, review links, promo codes, schedule), audit log, CSV export. Works on phone/tablet (drawer menu) and desktop.
- **Tests:** 115 unit tests (pricing, dates, templates, dispatcher, schemas, tape-chart maths) and a 17-scenario Playwright suite (EN/AR booking, sold-out/min-stay, race, staff flows, cron auth, middleware). Lighthouse mobile on `/en`: Performance 85 · Accessibility 100 · Best practices 100 · SEO 100.

## 3. What is NOT finished / placeholders (honest list)

| Item | Status | What to do |
|---|---|---|
| **Room counts per type** | Family Deluxe 4, Sama Suite City View 2, Sama Suite Mountain View 2 are confirmed (12 Nov). Chalet / Deluxe 14 / 14 / 14 are still placeholders | `/rooms` → Rooms tab: add, remove or re-type rooms. `/rooms` → room type card → *For sale online*: the most rooms the website may book per night (empty = all); *Price per night*: the base rate, same as on `/rates` |
| **Rates** | Placeholders OMR 50 / 55 / 65 / 70 / 85 / 95, weekend (Thu+Fri) +20 % | `/rates` → set real base rates and seasons |
| **Room photos** | Real photos but thin: Sama Suites reuse Deluxe shots, Deluxe Mountain View reuses the twin-bed shot | `/rooms` → Room types → upload real photos (stored in Supabase Storage `bk-room-images`) |
| **Website photos** | Every other photo on the guest site (hero, welcome, experiences, facilities, The Peak, contact, policies, sharing image, logo) is a *slot* with a sensible default | `/website` → Photos: Upload, pick from the library, or reset to default per slot |
| **Transfer price** | OMR 15 per car each way is a placeholder | `/addons` → edit "4WD transfer up/down" |
| **APEX photos** | The APEX page and add-on card use hotel aerial photos | `/addons` → Edit → Upload photo (or `/website` → APEX → Hero photo to override the page hero only) |
| **Review links** | Empty | `/settings` → Reviews: paste the Google "write a review" short link (g.page/r/…) and TripAdvisor |
| **Cancellation policy text** | Sensible default (48 h, first night charged) | `/settings` → Cancellation |
| **Children pricing** | Children are free up to the room's max (an extra bed is an add-on, OMR 10 per night; it does not raise the room's max) | Policy decision; can be added as a rate rule later |
| **WhatsApp templates** | Code is ready; sends will fail with a clear error until the 3 templates are **approved** in Meta | Section 4 |
| **Resend domain** | Falls back to `onboarding@resend.dev` if `samahotel.net` is not verified | Section 5 |
| **New-booking alert email** | On by default, goes to `reservations@samahotel.net` and `operations@samahotel.net` | `/messaging` → New-booking alert: change the addresses (comma-separated) or switch it off; *Send test* sends a sample marked TEST |
| Drag-and-drop on the calendar | Not built (use "Move to room" in the booking drawer) | — |
| Arabic UI for the back-office | Menu and most screens are bilingual; a few admin dialogs are English-only | — |
| Legacy CRM "Bookings" screens | `/bookings` now redirects to `/reservations` (the old form did not check inventory or prices) | — |
| Old CRM automations (table `automations`: `booking_created`, `pre_arrival`, `post_stay`, `birthday`, `win_back`) | **Switched off**, all five (27 Dec). Their runner is not connected to the hotel's WhatsApp number, and the engine sends its own messages. `/automations` shows the engine's messages; the old rows stay in the database, unseen | Leave them off (DECISIONS 70) |

## 4. WhatsApp — shared number, one-click setup, the 3 templates

The hotel shares the SAAS project's WhatsApp number (already registered in Meta). Everything below is done from the back-office page **`/messaging` → WhatsApp setup** (super_admin) once the credentials are in Vercel:

1. Vercel → project `sama-crm` → Settings → Environment Variables (Production): copy `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET` and the verify token from the `saas` project (its name `WHATSAPP_WEBHOOK_VERIFY_TOKEN` is accepted as-is — or use Vercel *shared* variables linked to both projects). Add `WHATSAPP_FORWARD_URL=https://saas-rho-kohl.vercel.app/api/webhooks/whatsapp` and `WHATSAPP_FORWARD_SENDERS=96877332220` (the SAAS admin number). Redeploy.
2. Open `/messaging/whatsapp`: it shows the token, the number, the WhatsApp Business Account and where webhooks currently point. If the account shows as *unknown*, paste the **WhatsApp Business Account ID** (Meta → WhatsApp → API Setup, next to the phone number id) into the field on the page and save — no redeploy needed.
3. Press **Point this number's webhooks here** — an alternate callback set on the business phone number itself (Meta's most specific override; account-level is the fallback); the SAAS app's dashboard settings stay as they are. From then on the hotel receives every event and relays the SAAS admins' messages + all delivery receipts to SAAS (guest replies never reach the SAAS bot, which would otherwise answer them with "this is an automated number").
4. Press **Create / resubmit templates** — creates the missing guest templates in `en` + `ar` (bodies from `docs/message-content.md`) and resubmits rejected ones with the current text and category. Confirmation, pre-arrival and post-stay are **Utility**; the check-in day guide and the one-month offer are **Marketing** and the dispatcher sends them only to guests with marketing consent and an Oman or GCC number. Status shows PENDING → APPROVED, usually within minutes. If Meta rejects one for `INCORRECT_CATEGORY`, the row shows Meta's verdict (e.g. *Meta says: MARKETING*): fix the wording in `src/lib/messaging/templates/whatsapp-bodies.ts` + `docs/message-content.md` (or the category in `MESSAGE_KIND_CATEGORY`, `src/lib/messaging/types.ts`), deploy, press the button again. An approved template whose text or category no longer matches the code gets a per-row **Resubmit** (it goes back to review and cannot be sent until approved again).
5. If the website's "Chat on WhatsApp" number differs from the Cloud API number, press **Use this number on the website**.
6. `/messaging` → Send test (pre-arrival) to your own phone.

Manual alternative (Meta dashboard) — only if the page cannot reach Meta:

Meta Business Manager → WhatsApp Manager → Message templates → Create. Category **Utility** unless marked, one template per language (**English** and **Arabic**), names exactly:

1. `sama_booking_confirmation` — 8 variables: {{1}} guest name, {{2}} booking ref, {{3}} room, {{4}} check-in, {{5}} check-out, {{6}} nights, {{7}} total OMR, {{8}} hotel location link
2. `sama_pre_arrival_guide` — 3 variables: {{1}} guest name, {{2}} check-in date, {{3}} directions link
3. `sama_check_in_day` (**Marketing**) — 1 variable: {{1}} guest name
4. `sama_post_stay_review` — 4 variables: {{1}} guest name, {{2}} check-in, {{3}} check-out, {{4}} review link
5. `sama_return_offer` (**Marketing**) — 2 variables: {{1}} guest name, {{2}} website

The check-in day and one-month messages also need migration `0017_guest_message_kinds.sql`, applied after the app is deployed.

The exact body texts to paste are in **`docs/message-content.md`** (they match the code variable-for-variable). Until approval, the queue shows `failed` with "Template … is not approved" and does not retry; press **Retry** in `/messaging` after approval. The webhook URL (`https://<domain>/api/webhooks/whatsapp`) and verify token are the CRM's existing ones — nothing to change in Meta.

No new Vercel env vars are needed for WhatsApp — the CRM's `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` are reused.

**Marketing templates (`/templates`, super_admin).** Every template on the account with its live Meta status; *New template* builds one from scratch — header (text with one variable, or an image / video / PDF whose sample is uploaded to Meta from the editor), body with `{{1}}…` variables and sample values, footer, quick-reply / URL / phone buttons — validates it against Meta's limits and submits it (usually approved within minutes for MARKETING; check the status chips). Approved / rejected / paused templates can be edited (Meta reviews again) or deleted. To send one: *Campaigns → New campaign*, channel WhatsApp, message type *Approved template*, choose the template, say how each variable is filled (guest's name, first name, last room type, terms link, or fixed text), upload the header image if the template has one, check the preview, *Save & send*. Arabic guests get the Arabic variant when it is approved, everyone else English. Template campaigns go out at any time (no 24-hour window). Uploading a sample image for a template header needs the Meta **app id**: if `/messaging/whatsapp` shows the Meta app as *unknown*, enter it there (Meta for Developers → the app → the id at the top of the dashboard; for the shared SAAS app it is the "Mpire Notifications" app). Run migration `supabase/migrations/0012_campaign_templates.sql` if the database was not migrated by the session that shipped this (it adds `campaigns.wa_template_*` and the public `wa-media` bucket).

## 4b. WhatsApp assistant (6 Dec) — AI replies to guests

**What it does.** When switched on, every guest message on WhatsApp gets an answer within seconds, in the guest's language: hotel questions (times, location, rooms, add-ons, cancellation policy — read live from `/settings`, `/rooms` and `/addons`), availability and tax-inclusive prices for the dates asked (from the booking engine, same numbers as the website) and a link that opens the booking page with the dates filled in. For a group of any size it works out how many rooms are needed, checks them and gives the total, with 10% off the rooms from 6 rooms (`GROUP_DISCOUNT_*` in `src/lib/booking-engine/group-plan.ts`); up to 5 rooms it gives a link that books them all, above that it emails the desk every detail once the guest agrees, and goes on answering. Those rooms are **not held**: the desk takes them off the website and confirms in the chat. It cannot create, change or cancel a booking. For an existing booking, a complaint, payment, the hall or an event, a travel agency, an official quotation, an attachment, a request for a person, or anything it has no fact for, it **hands over**: the guest is told the team will reply, the desk gets an email (the *New-booking alert* addresses) with a summary and a link to the chat, and the assistant stops answering that conversation.

**Staff always win.** Replying from the inbox pauses the assistant on that chat (12 hours by default). The inbox's guest panel shows *Assistant: On / Off*, why it handed over, and a button to pause it for that guest or let it answer again. Its replies are labelled *Assistant* in the thread. It never answers the SAAS admins' numbers, opt-outs (STOP / إلغاء), reactions or stickers, and it sends at most 30 replies per guest per day before handing over.

**It is OFF.** To switch it on:

1. Apply `supabase/migrations/0016_whatsapp_assistant.sql` (adds `contacts.bot_paused_until`, `contacts.bot_handoff_reason`, `messages.sent_by`; additive, safe to re-run).
2. Create an API key at console.anthropic.com (set a monthly spend limit there), add it in Vercel as `ANTHROPIC_API_KEY` (Production), redeploy.
3. `/messaging` → **WhatsApp assistant**: *AI key* and *Database update* must both show **Ready**. Fill *Extra facts* with what the system does not hold (breakfast and restaurant hours, pool, parking, pets, the 4WD rule at the checkpoint…). Use **Try it** to ask questions as a guest would — nothing is sent or stored.
4. Put your own mobile number in *Answer only these numbers*, switch on, and message the hotel number from that phone. When you are happy, empty that field: it then answers every guest.

The page refuses to switch on, with the reason, while the key or the migration is missing. If the AI service is down or slow the assistant stays silent and the message waits in the inbox as before. Model: Claude Opus 5.5 (`BOT_MODEL` in `src/lib/bot/reply.ts`); the instructions it follows are in `src/lib/bot/prompt.ts`.

**A number of its own (instead of the one shared with SAAS).** The code does not care which number is connected; moving is configuration:

1. Get a number that is not registered on WhatsApp (a new SIM or a landline that can receive a call).
2. Meta Business → WhatsApp Manager → *Phone numbers* → **Add phone number**, in the same WhatsApp Business Account; verify it with the code Meta sends. (Same account = the approved templates keep working.)
3. Copy the new number's **Phone number ID** into Vercel as `WHATSAPP_PHONE_NUMBER_ID`; delete `WHATSAPP_FORWARD_URL` and `WHATSAPP_FORWARD_SENDERS` (nothing is shared any more); redeploy.
4. `/messaging/whatsapp` → **Point this number's webhooks here**, then **Use this number on the website**.
5. In the SAAS project nothing changes — it keeps the old number.

## 5. Email (Resend)

Resend → Domains → add `samahotel.net` → add the DNS records shown (DKIM + SPF, usually 3 TXT/CNAME records at your DNS host) → wait for "Verified". Then set `EMAIL_FROM="Sama Hotel <reservations@samahotel.net>"` in Vercel (it is already set in the CRM — check the value). Until the domain verifies, guest emails go out from `onboarding@resend.dev` (flagged in the log).

**New-booking alert to the desk.** Every booking — made on the website or entered in the back-office — sends one English email to `reservations@samahotel.net` and `operations@samahotel.net` with the full details (guest and contact, room and dates, beds, add-ons with their notes, special requests, promo code, the itemised price, nightly rates, and an *Open in the back-office* button). Change the address or switch it off under `/messaging` → **New-booking alert**; *Send test* sends a sample booking (subject prefixed *TEST*) to the addresses typed in the box, without saving them. Each attempt appears in the send log as kind *New-booking alert (desk)*; a failed send is retried by the cron (up to three times per address, within 48 hours of the booking). Adding an address later does not back-fill earlier bookings to it.

> **Until the domain is verified in Resend, check that the alert actually arrives.** Resend's shared `onboarding@resend.dev` sender may only deliver to the email address that owns the Resend account, so the desk alert (and guest emails) can bounce for any other address — the log row then shows `fallback_sender: true` and a Resend error. Verifying `samahotel.net` (above) fixes this for good.

## 6. Domain — moving `www.samahotel.net` from Wix to this site (3 Nov)

**Today.** `samahotel.net` is served by Wix: the nameservers are `ns2.wixdns.net` / `ns3.wixdns.net`, the bare domain points at Wix's IPs (`185.230.63.*`) and `www` is a CNAME to `cdn3.wixdns.net`. The mailboxes `@samahotel.net` and Resend's sending records live in that same Wix DNS zone, so **do not change the nameservers** — change only the two web records below. The booking site then lives at `https://www.samahotel.net` (the earlier `book.samahotel.net` plan is superseded); `samahotel.net` without `www` redirects there.

1. **Vercel** — *done on 3 Nov from the assistant session*: `www.samahotel.net` is attached to `sama-crm` (Production, verified, no ownership TXT needed) and `samahotel.net` is attached as a permanent (308) redirect to it. If this ever needs redoing: Settings → Domains → *Add* both as described. Vercel's Domains page shows the DNS records it expects; on 3 Nov it recommended:
   - `A` for `samahotel.net`: `216.150.1.1` and `216.150.16.1` (older alternative: `76.76.21.21`)
   - `CNAME` for `www`: `82d92ed2687830c1.vercel-dns-016.com` (generic alternative: `cname.vercel-dns.com`)
   - a `TXT` record for `_vercel` **only if** Vercel asks for ownership verification.
2. **Wix** → Domains → `samahotel.net` → Domain Actions / **Manage DNS Records**:
   - A records, host `@` (blank): delete Wix's `185.230.63.*` entries and add the Vercel A value(s) from step 1.
   - CNAME, host `www`: change `cdn3.wixdns.net` to the Vercel CNAME from step 1.
   - Add the `_vercel` TXT only if step 1 asked for it.
   - Leave every other record alone — MX, SPF/DKIM/DMARC (email), the Resend records, anything else.
   Wix will warn that the site will no longer be reachable at this domain; that is the intention. Keep the domain registration (and its renewal) — only the Wix *site* plan becomes unnecessary, and cancel that only once the switch is confirmed.
3. **Wait** until Vercel → Domains shows both entries as *Valid configuration* (usually minutes, at most a few hours). Certificates are automatic. `https://www.samahotel.net/en` then shows the new site; `https://samahotel.net` redirects to it.
4. **Vercel** — *done on 3 Nov*: `NEXT_PUBLIC_APP_URL` = `https://www.samahotel.net` (Production) and a production redeploy. `NEXT_PUBLIC_*` values are baked in at build time, so any later change needs a redeploy. Every absolute link follows this one variable: guest booking links in emails and WhatsApp, the desk alert's back-office button, canonical URLs, sitemap, robots, the built-in terms page and the WhatsApp webhook callback shown on `/messaging/whatsapp`. Two spots only follow it once the branch with `src/lib/app-url.ts` is merged: the "Book now" button URL of the marketing template pack and the default terms link (until then they keep the Vercel address, which still works).
5. **Check**: `https://www.samahotel.net/en` and `/ar`; `/login` — sign in again, a staff session from `sama-crm.vercel.app` does not carry over because cookies are per host; one test booking (confirmation email links must start with `https://www.samahotel.net/`); `https://www.samahotel.net/sitemap.xml`.
6. **Follow-ups**: `/messaging/whatsapp` shows a warning badge until the webhook is re-registered on the new host — one click there (the old `sama-crm.vercel.app` keeps receiving webhooks and both crons regardless). Optional: in Supabase `update bk_settings set value = jsonb_set(value, '{dispatch_url}', '"https://www.samahotel.net/api/cron/dispatch"') where key = 'cron';`; `supabase secrets set TERMS_LINK=https://www.samahotel.net/terms --project-ref vsxesrhoovabgsmvodvh` (or redeploy the automation-runner function, whose source default now says `www.samahotel.net`). Meta keeps approved templates as submitted, so the marketing pack's "Book now" button still points at the Vercel address until the pack is resubmitted from `/messaging/whatsapp`. Google Search Console: the Wix verification stops working once Wix no longer serves the domain — add `https://www.samahotel.net` as a new property (DNS TXT or HTML-tag verification) and submit the sitemap; update the website link on the Google Business Profile and Instagram.
7. **Old Wix page addresses**. Paths such as `/contact-us` or `/about` show the 404 page. Paths that coincide with back-office routes — `/rooms`, `/calendar`, `/settings`, `/reservations`, `/dashboard` — land on the staff **login** page instead (the login page links back to the guest site). If any old address is printed anywhere or ranks in Google, list them and redirects can be added in a few minutes.

## 7. Optional env vars (Vercel → Settings → Environment Variables)

| Var | Needed? | Purpose |
|---|---|---|
| `CRON_SECRET` | Optional | Vercel Cron sends it automatically; the dispatcher also accepts the secret stored in `bk_settings.cron` (pg_cron uses that one). Set it for defence in depth. |
| `BOOKING_TOKEN_SECRET` | Optional | Rotates guest booking-page links independently of the service key. |
| `NEXT_PUBLIC_GTM_ID` | Optional | Google Tag Manager on the guest site. |
| `NEXT_PUBLIC_APP_URL` | **Set** | Base URL for every absolute link — messages, sitemap, canonical URLs, webhook callback (currently the Vercel URL; set to `https://www.samahotel.net` and redeploy when Section 6 is done). |

## 8. Scheduling — how messages go out

Two independent timers hit `/api/cron/dispatch`: **Vercel Cron every 15 min** (`vercel.json`, Pro plan) and **pg_cron every 10 min** inside Supabase (job `bk-dispatch-10min`, migration 0007). Both are safe to run together (rows are locked before sending). Confirmations are additionally sent the moment a booking is made. Failed sends retry after 5 min, 30 min and 3 h, then stop; see `/messaging`. The desk's new-booking alert goes out at the same moment; the same cron run re-sends any alert of the last 48 hours that has not reached every configured address (after three failed attempts for one address it gives up on that address and leaves the log to tell the story; the two cron callers take a short lock on `bk_settings.staff_alert_cron` so they never both send).

## 9. Deploy / merge steps

Vercel deploys the production branch `claude/hotel-crm-nextjs-obex8g` automatically. Work lands by pull request from a `claude/*` branch (say "pr and merge" in the assistant session, or open and merge it on GitHub); a merge is live a couple of minutes later at `https://www.samahotel.net`. There is nothing to export or push by hand.

After the first production deploy, verify (10 minutes):
1. Open `https://sama-crm.vercel.app/ar` on your phone. Make a booking with your own number + email. Confirmation should arrive by email within a minute; WhatsApp once templates are approved.
2. Log in → `/reservations` → open it → **Cancel** → `/messaging` shows the two future messages as `cancelled`.
3. `/messaging` → "Send test" for pre-arrival and post-stay.
4. Security check (anon must NOT read bookings): `curl -s "https://vsxesrhoovabgsmvodvh.supabase.co/rest/v1/bk_bookings?select=ref" -H "apikey: <anon key>"` → returns `[]`.
5. Cron check: `curl -s https://sama-crm.vercel.app/api/cron/dispatch` → 401; with `-H "Authorization: Bearer <bk_settings.cron.secret>"` → JSON summary.

## 10. Running locally

```
npm ci
cp .env.example .env.local   # fill SUPABASE_SERVICE_ROLE_KEY (+ WhatsApp/Resend if you want real sends)
npm run dev                  # http://localhost:3000 → /en, /ar, /login
npm run test                 # unit tests
npm run e2e:local            # full e2e against the in-memory Supabase emulator (no credentials needed)
npm run build && npm run start
```
Migrations live in `supabase/migrations/` (`0005_booking_engine.sql` … `0010_booking_addons.sql`). Never change the database by hand — add `0011_…sql` and apply with `supabase db push` or the SQL editor. Regenerate types with `supabase gen types typescript --project-id vsxesrhoovabgsmvodvh > src/lib/database.types.ts` (keep the alias block at the bottom).

## 11. Staff — first 10 minutes

1. **Change a rate:** `/rates` → edit the base rate inline, or "Bulk set rate" for a date range. Check the month grid.
2. **Block a room:** `/blocks` → New → choose room or whole type, dates, reason. It disappears from availability immediately.
3. **Phone booking:** `/reservations` → New booking → type, dates, guest phone (+968 default) → the quote updates live → Confirm. The guest gets the confirmation at once.
4. **Resend a confirmation:** open the reservation → "Resend" (email / WhatsApp).
5. **Check-in / check-out:** from the calendar bar drawer or the reservation page.
5b. **Add-ons:** on a reservation, confirm the zipline / transfer request once APEX or the driver is booked; the dashboard shows "4WD pickup" on arrivals so the desk knows who to collect at the checkpoint.
6. **See what was sent:** `/messaging` (queue + log) or the guest's thread in the WhatsApp inbox.

**Twin or king (Deluxe rooms).** Both Deluxe types offer a choice of bed layout: the guest must pick *Twin beds* or *King bed* when booking (the two Deluxe rooms only, at launch — tick the layouts a type offers on `/rooms` → room type → *Guest chooses the bed layout*). The choice is stored on the booking, shown on the reservation, the calendar drawer and in the confirmation messages, and the room-assignment lists put rooms with that layout first. For that to work, record each Deluxe room's actual layout once: `/rooms` → Rooms tab → Edit → *Beds*. Rooms left as *not recorded* are listed after the matching ones. Migration `0013_bed_options.sql`.

## 11b. The website — design system and the `/website` page (15 Sept)

The guest site was redesigned as an editorial boutique-hotel site: light serif display type (Cormorant Garamond for Latin, Amiri for Arabic — self-hosted under `src/fonts/`), Nunito Sans / Tajawal body, a warm paper ground, ink-maroon text, gold only as hairlines and small accents, full-bleed photography, reveal-on-scroll motion that respects `prefers-reduced-motion`. Everything reusable is a `g-*` class in `src/app/globals.css` (typography, buttons, links, cards, forms, motion) and the tokens are in `tailwind.config.ts` (`paper`, `ink`, `font-display`).

**`/website` (super_admin)** controls the guest site without a deploy:

- **Photos** — every photo slot on the site, grouped by page (Brand · Home · Rooms · The Peak · APEX · Contact · Policies · Sharing). Each slot shows the current image, the recommended ratio, and three actions: *Upload* (JPEG/PNG/WebP/AVIF up to 8 MB → Supabase Storage bucket `bk-room-images/site/…`), *Library* (pick any photo already shipped with the site) and *Default* (back to the built-in photo). Room photos stay under `/rooms`, add-on photos under `/addons` (both now have an upload button).
- **Hero video** — two slots above the Home photos, *phones* and *computers*, each with *Upload* (MP4 up to 10 MB and 60 seconds, straight from the browser to `bk-room-images/site/video/…`) and *Remove*. Phones without a clip of their own use the computers' one; computers never use the upright phone clip. The hero photo loads first and stays for visitors with reduced motion, data saver or a slow connection; on an iPhone in Low Power Mode it stays until the first tap on the page. The clip has no buttons. Keep clips around 3 MB: every visitor downloads them. On phones the site's own clip starts from its own first picture and the headline rises from behind the hotel (DECISIONS 78); an uploaded clip starts from the hero photo and keeps the headline at the bottom, until someone traces its roof.
- **Words** — override, in English and Arabic, every headline and paragraph the home page shows (hero, welcome, rooms, experiences, facility captions, getting here, pay at the hotel, closing line), an optional announcement bar, and the intro paragraphs of the Rooms, The Peak and Contact pages. Grouped by page; empty = the built-in translation (shown as the placeholder).
- **Sections** — switch the optional home-page sections on or off (welcome, experiences, facilities, add-ons, getting here, closing photo).

Storage: one jsonb row `bk_settings.key = 'site'` (`{ images, videos, copy, sections }`, see `src/lib/bk/site-content.ts`). No migration was needed. The guest pages read it server-side with the service role (`getSiteContent()` in `src/components/guest/data.ts`) and fall back to the defaults on any error, so a missing key or a database hiccup never breaks a page. Changes are visible on the next page load (guest pages are rendered per request).

Adding a new photo slot = one entry in `SITE_IMAGE_SLOTS` (`src/lib/bk/site-content.ts`) + `siteImage(site, "key")` where the page renders it. Adding a built-in library photo = drop the file under `public/images/…` and append it to `src/lib/bk/site-library.ts`.

Strings: `messages/en.json` + `messages/ar.json`. Edit them with `node scripts/i18n-set.mjs '{"home.heroTitle":{"en":"…","ar":"…"}}'` (atomic, keeps both files in sync) rather than by hand. Spell-check with `npx --yes cspell@8 --no-progress --locale en-GB "messages/en.json" "src/**/*.{ts,tsx}" "docs/*.md" README.md HANDOFF.md DECISIONS.md` (word list in `.cspell.json`, British English).

One data fix to run once in the Supabase SQL editor (the seeded Arabic APEX tagline has a grammar slip; the live row, not the migration, is what guests read):

```sql
update public.bk_addons set tagline_ar = replace(tagline_ar, '310 متراً', '310 أمتار') where slug = 'apex-zipline';
```

Or simply edit the tagline on `/addons`.

## 11c. Redesign audit (15 Sept) — what was verified

Against the production build with the local Supabase emulator: `npm run build` clean (one pre-existing supabase-js Edge-runtime warning), the full Playwright suite 23/23 (desktop + mobile), typecheck/lint clean, 205 unit tests. A scripted crawl visited every guest page in EN and AR at 1440 px and 390 px (120 page visits, 55 internal links, 58 interactions: menu, language switch, gallery + lightbox, search editor, add-on stepper, booking steps, confirmation, .ics, cancellation dialog) with zero console or page errors, no untranslated keys and no Arabic-Indic digits. axe: one h1 and correct landmarks on every page; body text contrast ≥ 5:1 on every ground after the final token change. Performance: the home HTML is ~40 KB gzipped, first view loads 8 images, the largest 131 KB (hero as WebP). Back-office: photo upload / library / reset on `/website`, `/rooms` and `/addons` exercised; the front-desk role is denied `/website`.

Known, not blocking: `next/font/local` preloads every declared weight of all four families (~500 KB on a cold first view); if that matters on 3G, split rarely used weights into non-preloaded declarations in `src/fonts/index.ts`. The 404 page keeps the site's default `<title>`.

## 12. Files worth knowing

`docs/BOOKING-ARCHITECTURE.md` (how it fits together) · `docs/hotel-facts.md` (facts used) · `docs/message-content.md` (exact message texts) · `docs/existing-schema.md` · `docs/qa-report.md` · `DECISIONS.md` · `scripts/mock-supabase/README.md` (local emulator).
