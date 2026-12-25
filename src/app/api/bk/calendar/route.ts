import { NextResponse, type NextRequest } from "next/server";
import { getRoomTypes, searchAvailability } from "@/lib/bk/catalogue";
import { getPublicSettings } from "@/lib/bk/settings";
import { muscatToday } from "@/lib/booking-engine/dates";
import { addDays } from "@/lib/booking-engine/pricing";
import { logger } from "@/lib/logger";
import { monthCells, type CalendarRoom } from "@/components/guest/calendar-model";

// One month of the stay calendar: for every room type, the rate of each night
// (before taxes), or null when the website has none left. It asks the same
// `bk_availability` the search uses, one night at a time, so the calendar can
// never disagree with the results; the booking itself is checked again anyway.
// Public data only (no names, no counts), kept a minute at the edge.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function GET(req: NextRequest) {
  const month = req.nextUrl.searchParams.get("month") ?? "";
  if (!MONTH.test(month)) return NextResponse.json({ error: "invalid_month" }, { status: 400 });
  try {
    const [types, settings] = await Promise.all([getRoomTypes(), getPublicSettings()]);
    const today = muscatToday();
    const last = addDays(today, settings.booking.max_advance_days + settings.booking.max_nights);
    const dates = monthCells(month).filter((d): d is string => d !== null && d >= today && d <= last);
    const rooms: CalendarRoom[] = types.map((rt) => ({ slug: rt.slug, maxAdults: rt.max_adults, maxChildren: rt.max_children, rates: {} }));
    const bySlug = new Map(rooms.map((r) => [r.slug, r]));
    await Promise.all(
      dates.map(async (date) => {
        const { rows, error } = await searchAvailability(date, addDays(date, 1), 1, 0);
        // A night that cannot be read stays absent: the calendar shows the day without a price.
        if (error !== null) return;
        for (const row of rows) {
          const room = bySlug.get(row.slug);
          if (room) room.rates[date] = row.available_count > 0 ? (row.nightly[0]?.rate ?? null) : null;
        }
      })
    );
    return NextResponse.json({ rooms }, { headers: { "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=120" } });
  } catch (err) {
    logger.error("guest.calendar", "month not readable", { month, error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
