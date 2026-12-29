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
        counts: z.array(z.number().int().min(0).max(ADDON_QUANTITY_HARD_MAX)).optional(),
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

/** The guest has opened the booking form in this tab. */
export function hasBookingDraft(): boolean {
  return read() !== null;
}

type RoomChoices = z.infer<typeof roomSchema>;

/**
 * What was chosen for each room, moved to a changed list of rooms: beds and
 * meals stay with their room, not with its number. `from` names the old place
 * of each room now on the list, or -1 for a room nothing is known about. A
 * meal goes to such a room too; it starts with no extra bed, or adding a room
 * would add a bed nobody asked for.
 */
export function moveChoices(old: RoomChoices, from: number[]): RoomChoices {
  return {
    ...old,
    beds: from.map((at) => old.beds[at] ?? ""),
    addons: Object.fromEntries(
      Object.entries(old.addons).map(([slug, a]) => {
        if (a.counts) {
          const counts = from.map((at) => a.counts?.[at] ?? 0);
          return [slug, { ...a, counts, quantity: counts.reduce((s, c) => s + c, 0) }];
        }
        return [slug, { ...a, without: from.flatMap((at, i) => (a.without?.includes(at) ? [i] : [])) }];
      }),
    ),
  };
}

/** Where each room was in the booking this one grew out of. Of two alike with different choices it can't be told which one left, so neither is guessed. */
export function matchRooms(before: string[], now: string[], old: RoomChoices): number[] {
  const choices = (at: number) => JSON.stringify([old.beds[at] ?? "", ...Object.values(old.addons).map((a) => a.counts?.[at] ?? a.without?.includes(at) ?? false)]);
  return now.map((slug, i) => {
    const places = before.flatMap((s, at) => (s === slug ? [at] : []));
    const count = now.filter((s) => s === slug).length;
    if (places.length > count && new Set(places.map(choices)).size > 1) return -1;
    return places[now.slice(0, i).filter((s) => s === slug).length] ?? -1;
  });
}

/**
 * The contact details typed on any room, with the beds, requests and extras
 * chosen for these rooms. When a room was just added or taken out, the rest
 * comes from the booking it grew out of (the one saved last), which is newer
 * than anything kept for the same rooms before it.
 */
export function loadBookingDraft(slugs: string[]): RoomDraft | null {
  const draft = read();
  if (!draft) return null;
  const key = slugs.join("~");
  const last = draft.last ? draft.rooms[draft.last] : undefined;
  const before = draft.last?.split("~") ?? [];
  if (last && draft.last !== key && (before.length > 1 || slugs.length > 1) && before.some((s) => slugs.includes(s))) {
    return { ...draft.contact, ...moveChoices(last, matchRooms(before, slugs, last)) };
  }
  return { ...draft.contact, ...(draft.rooms[key] ?? { beds: [], specialRequests: "", addons: {} }) };
}

/** The guest takes out room `index`: the others keep exactly what was chosen for them, also when two are alike. */
export function takeOutOfDraft(slugs: string[], index: number): void {
  const draft = read();
  const old = draft?.rooms[slugs.join("~")];
  if (!draft || !old) return;
  const stay = slugs.map((_, i) => i).filter((i) => i !== index);
  const key = stay.map((i) => slugs[i]).join("~");
  write({ ...draft, last: key, rooms: { ...draft.rooms, [key]: moveChoices(old, stay) } });
}

function write(draft: Draft): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    /* storage blocked (private mode, embedded): the form still works, it just forgets */
  }
}

export function saveBookingDraft(slugs: string[], d: Omit<RoomDraft, "addons">, addons: AddonSelectionMap): void {
  const { fullName, email, countryCode, phone, promoCode, beds, specialRequests } = d;
  const key = slugs.join("~");
  write({
    contact: { fullName, email, countryCode, phone, promoCode },
    last: key,
    rooms: { ...read()?.rooms, [key]: { beds, specialRequests, addons } },
  });
}
