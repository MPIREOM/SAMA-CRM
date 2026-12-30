// What the website tells Meta (Facebook and Instagram), and when.
// Pure: no server imports, no browser access, safe in tests.
//
// Nothing goes out unless the guest pressed "Allow" (components/guest/meta-consent.tsx).
// Three things then do: the pages opened, the booking form opened, the booking made.
// Never: a name, a phone number, an email, a booking reference or a staff page.

/** The dataset "Sama Hotel website" in the hotel's own ad account. Public by nature: every visitor's browser sees it. */
export const META_PIXEL_ID = "1953291762684922";

/** Only the real website reports: a preview or a laptop never counts as a visit. */
const LIVE_HOSTS = ["www.samahotel.net", "samahotel.net"];

export function isLiveHost(host: string): boolean {
  return LIVE_HOSTS.includes(host.toLowerCase());
}

/**
 * Guest pages Meta may know about. A booking's own pages carry the key to that
 * booking in their address, so Meta's code never reports from them.
 */
export function mayReport(path: string): boolean {
  return /^\/(en|ar)(\/|$)/.test(path) && !/^\/(en|ar)\/booking(\/|$)/.test(path);
}

/** Pages where the question would stand in the way, or already has its own place. */
export function mayAsk(path: string): boolean {
  return mayReport(path) && !/^\/(en|ar)\/(book\/.+|privacy(\/|$))/.test(path);
}

// ---------------------------------------------------------------------------
// The guest's answer
// ---------------------------------------------------------------------------

export type MetaAnswer = "yes" | "no";

/** Asked again after half a year. */
export const ANSWER_DAYS = 180;
/** Raise it when the question starts to cover more than it does now: every guest is then asked again. */
export const ANSWER_VERSION = 1;

export function saveAnswer(answer: MetaAnswer, now: number): string {
  return JSON.stringify({ v: ANSWER_VERSION, answer, at: now });
}

/** The answer kept in the browser, or null when there is none that still counts. */
export function readAnswer(saved: string | null, now: number): MetaAnswer | null {
  if (!saved) return null;
  try {
    const { v, answer, at } = JSON.parse(saved) as { v?: unknown; answer?: unknown; at?: unknown };
    if (v !== ANSWER_VERSION || typeof at !== "number" || now - at > ANSWER_DAYS * 86_400_000) return null;
    return answer === "yes" || answer === "no" ? answer : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Money: Meta's ad accounts don't list the Omani rial, so amounts go in US
// dollars, the hotel's ad account currency, at the rial's fixed rate.
// ---------------------------------------------------------------------------

export const META_CURRENCY = "USD";
const USD_PER_OMR = 2.6008;

export function toUsd(omr: number): number {
  return Math.round(omr * USD_PER_OMR * 100) / 100;
}

// ---------------------------------------------------------------------------
// A booking
// ---------------------------------------------------------------------------

export interface MetaPurchase {
  /** Lets Meta drop a repeat of the same booking; says nothing about it. */
  id: string;
  value: number;
  currency: string;
  rooms: number;
}

/** A confirmation opened again later, from the email or on another phone, is not a new booking. */
export const FRESH_MS = 30 * 60_000;

interface BookedRoom {
  source: string;
  status: string;
  created_at: string;
  total_omr: number;
}

/** What to report for a booking whose page is open, or null: only one just made on the website counts. */
export function purchaseOf(rooms: BookedRoom[], id: string, now: number): MetaPurchase | null {
  const live = rooms.filter((r) => r.source === "website" && r.status !== "cancelled" && r.status !== "no_show");
  if (live.length === 0 || live.length !== rooms.length) return null;
  const age = now - Date.parse(live[0].created_at);
  if (!(age < FRESH_MS)) return null;
  const total = live.reduce((sum, r) => sum + Number(r.total_omr), 0);
  if (!(total > 0)) return null;
  return { id, value: toUsd(total), currency: META_CURRENCY, rooms: live.length };
}

/**
 * The booking as an image address, the form Meta documents for a page without
 * its script. The script would send this page's own address, and with it the key
 * to the guest's booking; here the address is ours to write.
 */
export function purchaseUrl(p: MetaPurchase, opts: { locale: string; origin: string; now: number; fbp?: string; fbc?: string }): string {
  const q = new URLSearchParams({
    id: META_PIXEL_ID,
    ev: "Purchase",
    dl: `${opts.origin}/${opts.locale}/booking`,
    ts: String(opts.now),
    eid: p.id,
    "cd[value]": p.value.toFixed(2),
    "cd[currency]": p.currency,
    "cd[num_items]": String(p.rooms),
  });
  if (opts.fbp) q.set("fbp", opts.fbp);
  if (opts.fbc) q.set("fbc", opts.fbc);
  return `https://www.facebook.com/tr?${q}`;
}

/** One cookie out of document.cookie. */
export function cookieValue(all: string, name: string): string | undefined {
  const hit = all.split("; ").find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : undefined;
}
