// The things the assistant can DO: look up live availability and prices, send
// pictures of the hotel, take a guest off offers, and hand the conversation to the reservations
// team. The definitions are what the model sees; `runTool` executes a call against injected functions
// so the logic is tested without a database.

import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { formatTotal } from "@/lib/booking-engine/pricing";
import type { AvailabilityRow, QuoteResult } from "@/lib/bk/types";
import { MAX_PICTURES_PER_REPLY, type HotelPicture } from "./pictures";

export const BOT_TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "check_availability",
    description:
      "Look up which room types are free for the given dates and guests, with the total price in OMR including taxes and fees, and a booking link for each. Call this before stating any price or availability, and again whenever the dates or the number of guests change. Dates are YYYY-MM-DD in hotel time.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        check_in: { type: "string", description: "Arrival date, YYYY-MM-DD." },
        check_out: { type: "string", description: "Departure date, YYYY-MM-DD (after check_in)." },
        adults: { type: "integer", description: "Number of adults, at least 1." },
        children: { type: "integer", description: "Number of children, 0 if none." },
        language: { type: "string", enum: ["en", "ar"], description: "Language of the booking page to link to — the guest's language." },
      },
      required: ["check_in", "check_out", "adults", "children", "language"],
      additionalProperties: false,
    },
  },
  {
    name: "send_pictures",
    description:
      "Send the guest pictures of the hotel in this chat. Use it when the guest asks to see something. Give the ids of 1 to 3 pictures from the picture list that show what the guest asked about. They go out right after your written reply, each with its caption.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        pictures: { type: "array", items: { type: "string" }, description: "Ids from the picture list, best match first, at most 3." },
        language: { type: "string", enum: ["en", "ar"], description: "Language of the captions — the guest's language." },
      },
      required: ["pictures", "language"],
      additionalProperties: false,
    },
  },
  {
    name: "stop_offers",
    description:
      "Take this guest off the hotel's offers and other marketing messages. Use it whenever the guest says, in any words or language, that they do not want offers, promotions or messages from the hotel. Messages about their own booking still reach them. Then confirm it in one short line.",
    strict: true,
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
  {
    name: "hand_off_to_staff",
    description:
      "Hand this conversation to the reservations team and stop answering it. Use for existing bookings (changes, cancellations, refunds, invoices), complaints, payment, group or event requests, attachments you cannot open, a request to speak to a person, or anything you cannot answer from the facts you have. After calling it, tell the guest briefly that the team will reply here.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        reason: {
          type: "string",
          enum: ["existing_booking", "complaint", "payment", "group_or_event", "attachment", "asked_for_person", "unknown_answer", "other"],
        },
        summary: { type: "string", description: "One or two sentences in English for the staff: what the guest wants and any details already given (dates, guests, booking reference)." },
      },
      required: ["reason", "summary"],
      additionalProperties: false,
    },
  },
];

const AvailabilityInput = z.object({
  check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.number().int().min(1).max(20),
  children: z.number().int().min(0).max(20),
  language: z.enum(["en", "ar"]),
});

const HandoffInput = z.object({
  reason: z.string().min(1).max(40),
  summary: z.string().max(1000),
});

const PicturesInput = z.object({
  pictures: z.array(z.string().max(100)).min(1).max(20),
  language: z.enum(["en", "ar"]),
});

export interface Handoff {
  reason: string;
  summary: string;
}

export interface ToolDeps {
  searchAvailability: (
    checkIn: string,
    checkOut: string,
    adults: number,
    children: number
  ) => Promise<{ rows: AvailabilityRow[]; error: null } | { rows: null; error: string }>;
  getQuote: (params: {
    roomTypeId: string;
    checkIn: string;
    checkOut: string;
    adults: number;
    children: number;
  }) => Promise<{ quote: QuoteResult; error: null } | { quote: null; error: string }>;
  roomNames: Map<string, { en: string; ar: string }>;
  /** Public origin of the guest site, no trailing slash. */
  siteOrigin: string;
  onHandoff: (handoff: Handoff) => Promise<void> | void;
  /** Record that the guest wants no more offers. */
  onStopOffers: () => Promise<void>;
  /** Every picture the assistant may send. */
  pictures: HotelPicture[];
  /** WhatsApp will accept this file (it exists, right format, not too large). */
  pictureReachable: (url: string) => Promise<boolean>;
  /** Pictures chosen for this reply so far; the caller sends them after the text. */
  chosen: { pictures: HotelPicture[]; language: "en" | "ar" };
}

export interface ToolOutcome {
  content: string;
  isError: boolean;
}

const AVAILABILITY_ERRORS: Record<string, string> = {
  invalid_dates: "The dates are not valid: check_out must be after check_in. Ask the guest to confirm the dates.",
  past_date: "The check-in date is in the past. Ask the guest for future dates.",
  too_many_nights: "The stay is longer than can be booked online. Hand over to staff for long stays.",
  unknown: "Availability could not be checked right now. Hand over to staff.",
};

export function bookingLink(origin: string, language: "en" | "ar", slug: string, q: { check_in: string; check_out: string; adults: number; children: number }): string {
  const params = new URLSearchParams({ checkin: q.check_in, checkout: q.check_out, adults: String(q.adults), children: String(q.children) });
  return `${origin}/${language}/book/${slug}?${params.toString()}`;
}

async function checkAvailability(raw: unknown, deps: ToolDeps): Promise<ToolOutcome> {
  const parsed = AvailabilityInput.safeParse(raw);
  if (!parsed.success) {
    return { content: "Invalid input: dates must be YYYY-MM-DD, adults at least 1, children 0 or more.", isError: true };
  }
  const q = parsed.data;
  const search = await deps.searchAvailability(q.check_in, q.check_out, q.adults, q.children);
  if (search.error !== null) {
    return { content: AVAILABILITY_ERRORS[search.error] ?? AVAILABILITY_ERRORS.unknown, isError: true };
  }

  const candidates = search.rows.filter((r) => r.fits_capacity && r.available_count > 0);
  const quoted = await Promise.all(
    candidates.map(async (row) => {
      const res = await deps.getQuote({ roomTypeId: row.room_type_id, checkIn: q.check_in, checkOut: q.check_out, adults: q.adults, children: q.children });
      return { row, quote: res.quote };
    })
  );

  const rooms: Record<string, unknown>[] = [];
  const notBookable: Record<string, unknown>[] = [];
  for (const { row, quote } of quoted) {
    const name = deps.roomNames.get(row.slug) ?? { en: row.slug, ar: row.slug };
    if (!quote) continue; // price unknown → never offer it
    if (!row.min_stay_ok) {
      notBookable.push({ room: name.en, room_ar: name.ar, reason: `minimum stay is ${row.min_stay} nights for these dates` });
      continue;
    }
    // What the website may still sell (the online limit can be lower than the physical count).
    if (quote.web_available_count <= 0) continue;
    rooms.push({
      room: name.en,
      room_ar: name.ar,
      rooms_left: quote.web_available_count,
      nights: quote.nights,
      total_omr_including_taxes: formatTotal(quote.total),
      room_rate_omr_before_taxes: quote.room_subtotal.toFixed(3),
      booking_link: bookingLink(deps.siteOrigin, q.language, row.slug, q),
    });
  }

  const tooSmall = search.rows.length > 0 && search.rows.every((r) => !r.fits_capacity);
  return {
    content: JSON.stringify({
      check_in: q.check_in,
      check_out: q.check_out,
      adults: q.adults,
      children: q.children,
      available_rooms: rooms,
      ...(notBookable.length > 0 ? { not_bookable: notBookable } : {}),
      ...(rooms.length === 0
        ? {
            note: tooSmall
              ? "No single room fits this many guests. Suggest splitting into more than one room, or hand over to staff."
              : "Nothing is available online for these dates. Offer to check other dates, or hand over to staff.",
          }
        : { note: "Quote total_omr_including_taxes as the price. Give the booking_link of the room the guest chooses (or of the best one or two matches). Payment is at the hotel." }),
    }),
    isError: false,
  };
}

async function sendPictures(raw: unknown, deps: ToolDeps): Promise<ToolOutcome> {
  const parsed = PicturesInput.safeParse(raw);
  if (!parsed.success) return { content: "Invalid input: give 1 to 3 picture ids from the picture list, and the language.", isError: true };
  const ids = Array.from(new Set(parsed.data.pictures));
  const wanted = ids.map((id) => deps.pictures.find((p) => p.id === id)).filter((p): p is HotelPicture => Boolean(p));
  if (wanted.length === 0) {
    return { content: "None of these ids is in the picture list, so nothing will be sent. Use ids from the list only, or tell the guest there is no picture of that to send here.", isError: true };
  }
  const checked = await Promise.all(wanted.slice(0, MAX_PICTURES_PER_REPLY).map(async (p) => ({ p, ok: await deps.pictureReachable(p.url) })));

  const { chosen } = deps;
  chosen.language = parsed.data.language;
  for (const { p, ok } of checked) {
    if (ok && chosen.pictures.length < MAX_PICTURES_PER_REPLY && !chosen.pictures.includes(p)) chosen.pictures.push(p);
  }
  if (chosen.pictures.length === 0) {
    return { content: `These pictures cannot be sent right now. Tell the guest briefly and give them the website link where they can see them: ${deps.siteOrigin}/${chosen.language}/${wanted[0].page}`, isError: true };
  }
  return {
    content: `These go to the guest right after your reply, each with its caption:\n${chosen.pictures.map((p) => `- ${p.caption[chosen.language]}`).join("\n")}\nNow write the short message that comes before them. Do not count the pictures or paste their links.`,
    isError: false,
  };
}

/** Execute one tool call. Never throws: failures come back as an error result the model can act on. */
export async function runTool(name: string, input: unknown, deps: ToolDeps): Promise<ToolOutcome> {
  try {
    if (name === "check_availability") return await checkAvailability(input, deps);
    if (name === "send_pictures") return await sendPictures(input, deps);
    if (name === "stop_offers") {
      await deps.onStopOffers();
      return { content: "Done: this guest gets no more offers. Messages about their own booking still reach them. Confirm it in one short line, then answer anything else they asked.", isError: false };
    }
    if (name === "hand_off_to_staff") {
      const parsed = HandoffInput.safeParse(input);
      const handoff: Handoff = parsed.success ? parsed.data : { reason: "other", summary: "" };
      await deps.onHandoff(handoff);
      return { content: "Handed over. The reservations team has been notified and will reply in this chat. Tell the guest that briefly, then stop.", isError: false };
    }
    return { content: `Unknown tool: ${name}`, isError: true };
  } catch (e) {
    return { content: `The tool failed (${(e as Error).message}). Hand over to staff if you cannot continue.`, isError: true };
  }
}
