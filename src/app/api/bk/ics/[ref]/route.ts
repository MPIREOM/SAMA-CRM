import { NextResponse, type NextRequest } from "next/server";
import { countedRooms, groupRef, isLiveRoom, roomsOf } from "@/lib/booking-engine/groups";
import { verifyBookingToken, bookingUrl } from "@/lib/booking-engine/tokens";
import { formatLongDate } from "@/lib/booking-engine/dates";
import { getBookingByRef } from "@/lib/bk/bookings";
import { getPublicSettings } from "@/lib/bk/settings";
import { isLocale, type Locale } from "@/i18n/routing";
import { logger } from "@/lib/logger";
import { buildIcs } from "../build-ics";

// GET /api/bk/ics/[ref]?token=…&locale=en|ar → text/calendar
// Token-gated like the confirmation page; never lists or guesses bookings.

export const dynamic = "force-dynamic";

const REF_RE = /^[A-Z0-9-]{6,24}$/i;

export async function GET(request: NextRequest, { params }: { params: { ref: string } }) {
  const ref = params.ref.trim().toUpperCase();
  const token = request.nextUrl.searchParams.get("token");
  const localeParam = request.nextUrl.searchParams.get("locale");
  const locale: Locale = isLocale(localeParam) ? localeParam : "en";

  if (!REF_RE.test(ref) || !verifyBookingToken(ref, token)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  try {
    const [booking, settings] = await Promise.all([getBookingByRef(ref), getPublicSettings()]);
    if (!booking || !roomsOf(booking).some(isLiveRoom)) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    const hotelName = locale === "ar" ? settings.hotel.name_ar : settings.hotel.name_en;
    // Rooms booked together are one entry, under the reference the guest knows.
    const rooms = countedRooms(booking);
    const shownRef = groupRef(booking);
    const checkIn = rooms.reduce((d, r) => (r.check_in < d ? r.check_in : d), rooms[0].check_in);
    const checkOut = rooms.reduce((d, r) => (r.check_out > d ? r.check_out : d), rooms[0].check_out);
    const roomNames = rooms.map((r) => (r.room_type ? (locale === "ar" ? r.room_type.name_ar : r.room_type.name_en) : ""));
    const address = locale === "ar" ? settings.contact.address_ar : settings.contact.address_en;
    const description = [
      `${locale === "ar" ? "رقم الحجز" : "Booking reference"}: ${shownRef}`,
      ...roomNames,
      `${formatLongDate(checkIn, locale)} → ${formatLongDate(checkOut, locale)}`,
      locale === "ar" ? "الدفع في الفندق." : "Pay at the hotel.",
      settings.contact.maps_link,
    ]
      .filter(Boolean)
      .join("\n");

    const ics = buildIcs({
      ref: shownRef,
      summary: `${hotelName} — ${shownRef}`,
      description,
      location: `${hotelName}, ${address}`,
      checkIn,
      checkOut,
      checkInTime: settings.times.check_in,
      checkOutTime: settings.times.check_out,
      url: bookingUrl(shownRef, locale),
    });

    return new NextResponse(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="sama-${shownRef}.ics"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    logger.error("api.bk.ics", "failed to build ics", { ref, error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
