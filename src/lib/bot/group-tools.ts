// The assistant's two group tools: price a group of any size, and ask the
// reservations team to book one that the website's form does not take (more
// rooms than one online booking may hold, or a price with the group discount).

import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { addDays, formatTotal } from "@/lib/booking-engine/pricing";
import { encodePicks } from "@/lib/booking-engine/groups";
import {
  GROUP_DISCOUNT_MIN_ROOMS,
  GROUP_DISCOUNT_PCT,
  bestRooms,
  cheapestRooms,
  countRooms,
  discountedTotal,
  priceRooms,
  seatGuests,
  type RoomCount,
  type RoomStock,
} from "@/lib/booking-engine/group-plan";
import type { AvailabilityRow } from "@/lib/bk/types";
import { AVAILABILITY_ERRORS, bookingLink, type ToolDeps, type ToolOutcome } from "./tool-shared";

const MEALS = ["breakfast", "lunch", "dinner"] as const;
/** How far around the dates asked to look when there are not enough rooms. */
const NEARBY_DAYS = 7;

const STAY_PROPERTIES = {
  check_in: { type: "string", description: "Arrival date, YYYY-MM-DD." },
  check_out: { type: "string", description: "Departure date, YYYY-MM-DD (after check_in)." },
  adults: { type: "integer", description: "Number of adults in the whole group." },
  children: { type: "integer", description: "Number of children in the whole group, 0 if none." },
} as const;

const ROOMS_ITEMS = {
  type: "object",
  properties: { room: { type: "string", description: "Slug of the room type." }, count: { type: "integer", description: "How many rooms of this type." } },
  required: ["room", "count"],
  additionalProperties: false,
} as const;

const MEALS_PROPERTY = {
  type: "array",
  items: { type: "string", enum: [...MEALS] },
  description: "Meals to include for every room on every night. Empty unless the guest asked for them.",
} as const;

export const GROUP_TOOLS: Anthropic.Beta.Messages.BetaTool[] = [
  {
    name: "quote_group",
    description:
      `Work out how many rooms a group needs, check that they are free and give the total price in OMR including taxes and fees. Use it whenever one room is not enough or the guest wants more than one room, for a group of any size. The ${GROUP_DISCOUNT_PCT}% group discount for ${GROUP_DISCOUNT_MIN_ROOMS} rooms or more is already in the totals it returns. Call it again whenever the dates, the guests, the rooms or the meals change.`,
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        ...STAY_PROPERTIES,
        min_rooms: { type: "integer", description: "The number of rooms the guest wants, or the number of families when each wants its own room. 0 to let the hotel work it out." },
        rooms: { type: "array", items: ROOMS_ITEMS, description: "The exact rooms, only when the guest has chosen room types. Empty to get suggestions." },
        meals: MEALS_PROPERTY,
        language: { type: "string", enum: ["en", "ar"], description: "Language of the booking page to link to: the guest's language." },
      },
      required: ["check_in", "check_out", "adults", "children", "min_rooms", "rooms", "meals", "language"],
      additionalProperties: false,
    },
  },
  {
    name: "request_group_booking",
    description:
      `Ask the reservations team to book a group of ${GROUP_DISCOUNT_MIN_ROOMS} rooms or more (or any quote that came back with booking "team"). Call it once, after the guest has said yes to the rooms and the total from quote_group and has given a name for the booking; call it again only if they add or change something, with "Update" at the start of the notes. It checks the rooms and the price again and alerts the team with every detail. It does not book or hold the rooms: the team confirms in this chat.`,
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        ...STAY_PROPERTIES,
        rooms: { type: "array", items: ROOMS_ITEMS, description: "The rooms the guest agreed to, as in the quote." },
        meals: MEALS_PROPERTY,
        guest_name: { type: "string", description: "Name for the booking, as the guest gave it." },
        notes: { type: "string", description: "Anything else the guest asked for, in English: beds, cars, arrival time. Empty if nothing." },
      },
      required: ["check_in", "check_out", "adults", "children", "rooms", "meals", "guest_name", "notes"],
      additionalProperties: false,
    },
  },
];

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Stay = z.object({
  check_in: date,
  check_out: date,
  adults: z.number().int().min(1).max(300),
  children: z.number().int().min(0).max(300),
  rooms: z.array(z.object({ room: z.string().max(60), count: z.number().int().min(0).max(100) })).max(20),
  meals: z.array(z.enum(MEALS)).max(10),
});
const QuoteInput = Stay.extend({ min_rooms: z.number().int().min(0).max(300), language: z.enum(["en", "ar"]) });
const RequestInput = Stay.extend({ guest_name: z.string().trim().min(1).max(120), notes: z.string().max(1000) });

type StayInput = z.infer<typeof Stay>;
const fail = (content: string): ToolOutcome => ({ content, isError: true });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

interface Stock extends RoomStock {
  /** The offer in `price`, by name. */
  offer: string | null;
  name: { en: string; ar: string };
}

/** Free rooms and their prices for the dates, or what to tell the guest instead. */
async function loadStock(q: StayInput, deps: ToolDeps): Promise<{ stock: Stock[]; nights: number; minStay: string[]; error: null } | { error: ToolOutcome }> {
  const search = await deps.searchAvailability(q.check_in, q.check_out, 1, 0);
  if (search.error !== null) return { error: fail(AVAILABILITY_ERRORS[search.error] ?? AVAILABILITY_ERRORS.unknown) };
  const meals = Array.from(new Set(q.meals)).map((slug) => ({ slug, quantity: 1 }));
  const minStay: string[] = [];
  let nights = 0;
  let mealProblem = false;
  const stock = await Promise.all(
    search.rows
      .filter((r) => r.available_count > 0)
      .map(async (row): Promise<Stock | null> => {
        const room = deps.roomNames.get(row.slug);
        if (!room) return null;
        if (!row.min_stay_ok) {
          minStay.push(`${room.en}: minimum stay is ${row.min_stay} nights for these dates`);
          return null;
        }
        const res = await deps.getQuote({ roomTypeId: row.room_type_id, checkIn: q.check_in, checkOut: q.check_out, adults: 1, children: 0, addons: meals });
        if (!res.quote) {
          mealProblem ||= res.error.includes("addon_");
          return null; // price unknown: never offer it
        }
        nights = res.quote.nights;
        return {
          slug: row.slug,
          name: { en: room.en, ar: room.ar },
          maxAdults: room.maxAdults,
          maxChildren: room.maxChildren,
          free: Math.max(0, res.quote.web_available_count),
          price: res.quote.total,
          // An offer and the group discount are not added up: each room gets the lower of the two.
          groupPrice: Math.min(res.quote.total, discountedTotal(res.quote, GROUP_DISCOUNT_PCT)),
          offer: res.quote.offer ? `${res.quote.offer.title_en} / ${res.quote.offer.title_ar}` : null,
        };
      })
  );
  if (mealProblem) return { error: fail("One of these meals cannot be added right now. Call the tool again with no meals, and say that the team will help with meals.") };
  return { stock: stock.filter((s): s is Stock => s !== null && s.free > 0), nights, minStay, error: null };
}

/** The offers in these rooms' prices; for a group only where the offer is the better price. */
function offerNames(rooms: RoomCount[], stock: Stock[], group: boolean): string {
  const used = rooms.flatMap((r) => stock.filter((s) => s.slug === r.slug && s.offer && (!group || s.groupPrice === s.price)).map((s) => s.offer!));
  return Array.from(new Set(used)).join("; ");
}

const limitsOf = (stock: RoomStock[]) => (slug: string) => stock.find((s) => s.slug === slug) ?? { maxAdults: 0, maxChildren: 0 };

/** The rooms the guest chose, or why they cannot be had. */
function chosenRooms(q: StayInput, stock: Stock[], deps: ToolDeps): { rooms: RoomCount[]; error: null } | { error: ToolOutcome } {
  const wanted = new Map<string, number>();
  for (const r of q.rooms) if (r.count > 0) wanted.set(r.room, (wanted.get(r.room) ?? 0) + r.count);
  const rooms = Array.from(wanted, ([slug, count]) => ({ slug, count }));
  const unknown = rooms.find((r) => !deps.roomNames.has(r.slug));
  if (unknown) return { error: fail(`There is no room type "${unknown.slug}". Use the slugs in the list of room types.`) };
  const short = rooms.filter((r) => r.count > (stock.find((s) => s.slug === r.slug)?.free ?? 0));
  if (short.length > 0) {
    const free = short.map((r) => `${deps.roomNames.get(r.slug)!.en}: ${stock.find((s) => s.slug === r.slug)?.free ?? 0} free, ${r.count} asked`).join("; ");
    return { error: fail(`Not enough rooms of that type for these dates (${free}). Call quote_group with no rooms to see what does fit the group.`) };
  }
  if (!seatGuests(q, rooms, limitsOf(stock))) {
    const sleeps = rooms.reduce((s, r) => ({ a: s.a + r.count * limitsOf(stock)(r.slug).maxAdults, c: s.c + r.count * limitsOf(stock)(r.slug).maxChildren }), { a: 0, c: 0 });
    return { error: fail(`These rooms do not fit the group: together they sleep ${sleeps.a} adults and ${sleeps.c} children, and every room needs at least one adult. The group is ${q.adults} adults and ${q.children} children. Tell the guest and suggest rooms that fit (call quote_group with no rooms).`) };
  }
  return { rooms, error: null };
}

/** "3 rooms with 2 adults and 1 child; 2 rooms with 2 adults" */
function describeSeats(seats: { adults: number; children: number }[]): string {
  const groups = new Map<string, number>();
  for (const s of seats) {
    const who = `${plural(s.adults, "adult", "adults")}${s.children > 0 ? ` and ${plural(s.children, "child", "children")}` : ""}`;
    groups.set(who, (groups.get(who) ?? 0) + 1);
  }
  return Array.from(groups, ([who, n]) => `${plural(n, "room", "rooms")} with ${who}`).join("; ");
}

/** Dates close by with the same number of nights on which the whole group fits, nearest first. */
async function nearbyDates(q: StayInput, minRooms: number, deps: ToolDeps): Promise<{ check_in: string; check_out: string }[]> {
  const shifts = Array.from({ length: NEARBY_DAYS }, (_, i) => [i + 1, -(i + 1)]).flat();
  const checked = await Promise.all(
    shifts.map(async (days) => {
      const stay = { check_in: addDays(q.check_in, days), check_out: addDays(q.check_out, days) };
      const res = await deps.searchAvailability(stay.check_in, stay.check_out, 1, 0);
      return res.error === null && fits(q, minRooms, res.rows, deps) ? stay : null;
    })
  );
  return checked.filter((d): d is { check_in: string; check_out: string } => d !== null).slice(0, 3);
}

function fits(q: StayInput, minRooms: number, rows: AvailabilityRow[], deps: ToolDeps): boolean {
  const stock = rows
    .filter((r) => r.min_stay_ok && deps.roomNames.has(r.slug))
    .map((r) => ({ slug: r.slug, free: r.available_count, price: r.room_subtotal, groupPrice: r.room_subtotal, maxAdults: deps.roomNames.get(r.slug)!.maxAdults, maxChildren: deps.roomNames.get(r.slug)!.maxChildren }));
  const rooms = cheapestRooms(q, stock, minRooms);
  return rooms !== null && seatGuests(q, rooms, limitsOf(stock)) !== null;
}

export async function quoteGroup(raw: unknown, deps: ToolDeps): Promise<ToolOutcome> {
  const parsed = QuoteInput.safeParse(raw);
  if (!parsed.success) return fail("Invalid input: dates must be YYYY-MM-DD, adults 1 or more, children and min_rooms 0 or more, rooms with a slug and a count.");
  const q = parsed.data;
  const minRooms = Math.max(1, q.min_rooms);
  if (minRooms > q.adults) {
    return fail(`Every room needs at least one adult, so ${plural(q.adults, "adult", "adults")} can take at most ${plural(q.adults, "room", "rooms")}. Check the numbers with the guest.`);
  }
  const loaded = await loadStock(q, deps);
  if (loaded.error) return loaded.error;
  const { stock, nights, minStay } = loaded;

  const option = (label: string, rooms: RoomCount[]) => {
    const seats = seatGuests(q, rooms, limitsOf(stock));
    if (!seats) return null;
    const price = priceRooms(rooms, stock);
    const online = price.discountPct === 0 && price.rooms <= deps.maxRooms;
    const link =
      price.rooms === 1
        ? bookingLink(deps.siteOrigin, q.language, seats[0].slug, { check_in: q.check_in, check_out: q.check_out, adults: q.adults, children: q.children })
        : `${deps.siteOrigin}/${q.language}/book/rooms?${new URLSearchParams({ checkin: q.check_in, checkout: q.check_out, rooms: encodePicks(seats) }).toString()}`;
    return {
      option: label,
      number_of_rooms: price.rooms,
      rooms: rooms.map((r) => {
        const s = stock.find((t) => t.slug === r.slug)!;
        return { room: s.name.en, room_ar: s.name.ar, slug: r.slug, count: r.count, price_per_room_whole_stay_omr: formatTotal(price.discountPct > 0 ? s.groupPrice : s.price) };
      }),
      who_sleeps_where: describeSeats(seats),
      total_omr_including_taxes: formatTotal(price.total),
      ...(price.discountPct > 0 && price.total < price.normalTotal ? { group_discount: `${price.discountPct}% off the room price, already in the total`, total_without_discount_omr: formatTotal(price.normalTotal) } : {}),
      ...(offerNames(rooms, stock, price.discountPct > 0) ? { offer: `${offerNames(rooms, stock, price.discountPct > 0)}: already in the total` } : {}),
      ...(online ? { booking: "online", booking_link: link } : { booking: "team" }),
    };
  };
  type Option = NonNullable<ReturnType<typeof option>>;

  let options: Option[] = [];
  if (q.rooms.some((r) => r.count > 0)) {
    const chosen = chosenRooms(q, stock, deps);
    if (chosen.error) return chosen.error;
    options = [option("the rooms the guest asked for", chosen.rooms)].filter((o): o is Option => o !== null);
  } else {
    const best = bestRooms(q, stock, minRooms);
    const lowest = best && option("lowest price", best);
    if (lowest) {
      options.push(lowest);
      // The same group in one kind of room: what guests ask for next.
      const same = stock
        .map((s) => bestRooms(q, [s], minRooms))
        .filter((r): r is RoomCount[] => r !== null && !(best!.length === 1 && best![0].slug === r[0].slug))
        .map((r) => option(`everyone in ${stock.find((s) => s.slug === r[0].slug)!.name.en}`, r))
        .filter((o): o is Option => o !== null);
      options.push(...same);
    }
  }

  const sleeps = (key: "maxAdults" | "maxChildren") => stock.reduce((s, t) => s + t.free * t[key], 0);
  const free = stock.map((s) => ({ room: s.name.en, room_ar: s.name.ar, slug: s.slug, free: s.free, sleeps: `${plural(s.maxAdults, "adult", "adults")}${s.maxChildren > 0 ? ` and ${plural(s.maxChildren, "child", "children")}` : ""}` }));
  const base = {
    check_in: q.check_in,
    check_out: q.check_out,
    adults: q.adults,
    children: q.children,
    ...(q.meals.length > 0 ? { meals_included: Array.from(new Set(q.meals)) } : {}),
  };

  if (options.length === 0) {
    const other = await nearbyDates(q, minRooms, deps);
    return {
      content: JSON.stringify({
        ...base,
        options: [],
        free_rooms: free,
        free_rooms_in_total: countRooms(stock.map((s) => ({ slug: s.slug, count: s.free }))),
        free_rooms_sleep_in_total: `${sleeps("maxAdults")} adults and ${sleeps("maxChildren")} children`,
        ...(minStay.length > 0 ? { not_bookable: minStay } : {}),
        other_dates_with_enough_rooms: other,
        note:
          "The rooms still free do not hold the whole group on these dates. Say so plainly, with how many rooms are free, and offer the other dates listed (same number of nights), if any. Give no price until the guest picks dates that work. If the children are many and the rooms are not the problem, say that every room needs an adult and that older children can be booked as adults. If no other date suits them, offer that the reservations team looks into it, and call hand_off_to_staff if they want that.",
      }),
      isError: false,
    };
  }

  return {
    content: JSON.stringify({
      ...base,
      nights,
      options,
      free_rooms: free,
      ...(minStay.length > 0 ? { not_bookable: minStay } : {}),
      note:
        "Offer the first option, and at most one other. State number_of_rooms, the kind of room and total_omr_including_taxes exactly as given; never add up or change prices yourself. Prices are for the whole stay, not per night." +
        (q.meals.length > 0 ? " The totals include the meals; on the online form the guest adds them under Meals and extras." : " Meals are not included.") +
        ' booking "online": give the booking_link; the guest completes it there. booking "team": there is no link; if the guest agrees, ask for a name for the booking and call request_group_booking. Nothing is reserved yet.',
    }),
    isError: false,
  };
}

export async function requestGroupBooking(raw: unknown, deps: ToolDeps): Promise<ToolOutcome> {
  const parsed = RequestInput.safeParse(raw);
  if (!parsed.success || !parsed.data.rooms.some((r) => r.count > 0)) {
    return fail("Invalid input: the dates, the guests, the rooms the guest agreed to and a name for the booking are needed.");
  }
  const q = parsed.data;
  const loaded = await loadStock(q, deps);
  if (loaded.error) return loaded.error;
  const chosen = chosenRooms(q, loaded.stock, deps);
  if (chosen.error) return chosen.error;
  const price = priceRooms(chosen.rooms, loaded.stock);
  if (price.discountPct === 0 && price.rooms <= deps.maxRooms) {
    return fail(`${plural(price.rooms, "room", "rooms")} can be booked online. Call quote_group with these rooms and give the guest its booking_link.`);
  }

  const total = formatTotal(price.total);
  const alerted = await deps.onGroupRequest({
    guestName: q.guest_name,
    checkIn: q.check_in,
    checkOut: q.check_out,
    nights: loaded.nights,
    adults: q.adults,
    children: q.children,
    rooms: chosen.rooms.map((r) => {
      const s = loaded.stock.find((t) => t.slug === r.slug)!;
      return { name: s.name.en, count: r.count, price: formatTotal(price.discountPct > 0 ? s.groupPrice : s.price) };
    }),
    roomCount: price.rooms,
    meals: Array.from(new Set(q.meals)),
    discountPct: price.discountPct,
    total,
    normalTotal: formatTotal(price.normalTotal),
    notes: q.notes.trim(),
  });
  if (!alerted) return fail("The team could not be alerted. Call hand_off_to_staff with the full details in the summary, so that they see this conversation.");
  return {
    content: `The reservations team has the request: ${plural(price.rooms, "room", "rooms")}, total OMR ${total} including taxes and fees. If this total differs from the one you gave the guest, tell them the new one. Say that the team will confirm the booking here, and that the rooms are not held until then. Do not say they are booked or reserved. You can go on answering this guest.`,
    isError: false,
  };
}
