// What an upload does with each guest: whose number is it, are they on the
// website already, which language. Pure: used in the browser, by the server
// actions and in tests.

import { addDays } from "@/lib/booking-engine/pricing";
import { nameKey } from "./report";

/** The front-desk system lists a guest once they have checked out. A report may come this many days late; the database checks the same. */
export const LEFT_DAYS = 7;

export function hasLeft(checkOut: string, today: string): boolean {
  return checkOut <= today && checkOut >= addDays(today, -LEFT_DAYS);
}

/** A number seen with this many different guests is a tour company's or a guide's. */
export const SHARED_NAMES = 4;

export interface NumberUse {
  phone: string;
  name: string;
  checkIn: string;
}

/**
 * Numbers that are not one guest's own: used for many names, or for different
 * names on different days. A family arriving together under two or three names
 * keeps its number.
 */
export function sharedNumbers(uses: NumberUse[]): Set<string> {
  const byPhone = new Map<string, NumberUse[]>();
  for (const u of uses) byPhone.set(u.phone, [...(byPhone.get(u.phone) ?? []), u]);
  const shared = new Set<string>();
  byPhone.forEach((list, phone) => {
    const names = new Set(list.map((u) => nameKey(u.name)));
    if (names.size >= SHARED_NAMES || (names.size > 1 && new Set(list.map((u) => u.checkIn)).size > 1)) shared.add(phone);
  });
  return shared;
}

/** Words every second name here has; alone they don't make two names alike. */
const PARTICLES = new Set(["al", "el", "bin", "ibn", "bint", "abu", "de", "van", "von", "ال", "بن", "بنت", "ابو"]);

function nameWords(name: string): string[] {
  return nameKey(name)
    .split(" ")
    .filter((w) => w.length > 1 && !PARTICLES.has(w));
}

/** "Salim Al Harthy" and "SALIM SAID AL HARTHY": every word of the shorter name is in the longer one. One word alone is not enough. */
export function sameGuestName(a: string, b: string): boolean {
  const [short, long] = [nameWords(a), nameWords(b)].sort((x, y) => x.length - y.length);
  return short.length >= 2 && short.every((w) => long.includes(w));
}

const ARABIC_SPEAKING = new Set(["OM", "AE", "SA", "QA", "KW", "BH", "YE", "IQ", "JO", "LB", "SY", "PS", "EG", "SD", "LY", "TN", "DZ", "MA"]);
const GULF_NUMBER = /^\+(968|966|971|965|974|973)/;

/** The guest's nationality decides; without one, a Gulf number means Arabic, as on a new booking. */
export function guestLanguage(g: { name: string; nationality: string | null; phone: string | null }): "en" | "ar" {
  if (/[\u0600-\u06ff]/.test(g.name)) return "ar";
  if (g.nationality && /^[A-Z]{2}$/.test(g.nationality)) return ARABIC_SPEAKING.has(g.nationality) ? "ar" : "en";
  return g.phone && GULF_NUMBER.test(g.phone) ? "ar" : "en";
}

export interface WebsiteStay {
  name: string;
  phone: string;
  checkIn: string;
  checkOut: string;
}

/** The website booking this guest already has for the same days, if any. */
export function websiteMatch<B extends WebsiteStay>(g: { name: string; phone: string | null; checkIn: string; checkOut: string }, all: B[]): B | null {
  const bookings = all.filter((b) => b.checkIn <= g.checkOut && b.checkOut >= g.checkIn);
  return bookings.find((b) => g.phone && b.phone === g.phone) ?? bookings.find((b) => sameGuestName(b.name, g.name)) ?? null;
}
