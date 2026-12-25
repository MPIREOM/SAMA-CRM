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

/** Kept per booking: one room under its own name, several under all their names. */
const roomSchema = z.object({
  beds: z.array(z.enum(["twin", "king", ""])).catch([]),
  specialRequests: text(500),
  addons: z
    .record(
      z.string().regex(ADDON_SLUG_RE),
      z.object({
        quantity: z.number().int().min(0).max(ADDON_QUANTITY_HARD_MAX),
        note: z.string().max(ADDON_NOTE_MAX),
        without: z.array(z.number().int().min(0)).optional(),
      }),
    )
    .catch({}),
});

const draftSchema = z.object({ contact: contactSchema, last: z.string().optional().catch(undefined), rooms: z.record(z.string(), roomSchema).catch({}) });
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

/**
 * The contact details typed on any room, with the beds, requests and extras
 * chosen for these rooms. When a room was just added or taken out, the rest
 * comes from the booking it grew out of (the one saved last).
 */
export function loadBookingDraft(slugs: string[]): RoomDraft | null {
  const draft = read();
  if (!draft) return null;
  const own = draft.rooms[slugs.join("~")];
  if (own) return { ...draft.contact, ...own };
  const last = draft.last ? draft.rooms[draft.last] : undefined;
  const lastSlugs = draft.last?.split("~") ?? [];
  if (!last || !lastSlugs.some((s) => slugs.includes(s))) return { ...draft.contact, beds: [], specialRequests: "", addons: {} };
  // Beds follow their room type, each used once.
  const pool = lastSlugs.map((slug, i) => ({ slug, bed: last.beds[i] ?? ("" as const) }));
  const beds = slugs.map((slug) => {
    const at = pool.findIndex((p) => p.slug === slug);
    return at === -1 ? ("" as const) : pool.splice(at, 1)[0].bed;
  });
  const addons = Object.fromEntries(Object.entries(last.addons).map(([k, a]) => [k, { ...a, without: [] }]));
  return { ...draft.contact, beds, specialRequests: last.specialRequests, addons };
}

export function saveBookingDraft(slugs: string[], d: Omit<RoomDraft, "addons">, addons: AddonSelectionMap): void {
  try {
    const { fullName, email, countryCode, phone, promoCode, beds, specialRequests } = d;
    const key = slugs.join("~");
    const draft: Draft = {
      contact: { fullName, email, countryCode, phone, promoCode },
      last: key,
      rooms: { ...read()?.rooms, [key]: { beds, specialRequests, addons } },
    };
    sessionStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    /* storage blocked (private mode, embedded): the form still works, it just forgets */
  }
}
