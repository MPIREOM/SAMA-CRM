import { z } from "zod";
import type { AddonSelectionMap } from "./addon-picker";
import { ADDON_NOTE_MAX, ADDON_QUANTITY_HARD_MAX, ADDON_SLUG_RE } from "./schemas";

// What a guest typed into the booking form, kept for the visit so a reload, a
// change of dates or a look at another room never empties it. It lives in
// sessionStorage: on this device, in this tab, gone when the tab closes. The
// policy tick and the offers tick are never kept; a guest gives those afresh.

const KEY = "sama_booking_form";
const text = (max: number) => z.string().max(max).catch("");

const contactSchema = z.object({
  fullName: text(120),
  email: text(160),
  countryCode: z
    .string()
    .regex(/^\+\d{1,4}$/)
    .catch("+968"),
  phone: text(20),
  promoCode: text(30),
});

const roomSchema = z.object({
  bedPreference: z.enum(["twin", "king", ""]).catch(""),
  specialRequests: text(500),
  addons: z
    .record(z.string().regex(ADDON_SLUG_RE), z.object({ quantity: z.number().int().min(0).max(ADDON_QUANTITY_HARD_MAX), note: z.string().max(ADDON_NOTE_MAX) }))
    .catch({}),
});

const draftSchema = z.object({ contact: contactSchema, rooms: z.record(z.string(), roomSchema).catch({}) });
type Draft = z.infer<typeof draftSchema>;

export type RoomDraft = z.infer<typeof contactSchema> & z.infer<typeof roomSchema>;

function read(): Draft | null {
  try {
    const parsed = draftSchema.safeParse(JSON.parse(sessionStorage.getItem(KEY) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch {
    return null; // storage blocked, or not ours
  }
}

/** The contact details typed on any room, with the bed, requests and extras chosen on this one. */
export function loadBookingDraft(slug: string): RoomDraft | null {
  const draft = read();
  if (!draft) return null;
  return { ...draft.contact, ...(draft.rooms[slug] ?? { bedPreference: "", specialRequests: "", addons: {} }) };
}

export function saveBookingDraft(slug: string, d: Omit<RoomDraft, "addons">, addons: AddonSelectionMap): void {
  try {
    const { fullName, email, countryCode, phone, promoCode, bedPreference, specialRequests } = d;
    const draft: Draft = {
      contact: { fullName, email, countryCode, phone, promoCode },
      rooms: { ...read()?.rooms, [slug]: { bedPreference, specialRequests, addons } },
    };
    sessionStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    /* storage blocked (private mode, embedded): the form still works, it just forgets */
  }
}
