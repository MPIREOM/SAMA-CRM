import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isLocale, redirect, type Locale } from "@/i18n/routing";
import { getAddons, getQuote, getRoomTypes } from "@/lib/bk/catalogue";
import { getPublicSettings } from "@/lib/bk/settings";
import { muscatToday } from "@/lib/booking-engine/dates";
import { encodePicks, maxRoomsOf } from "@/lib/booking-engine/groups";
import { logger } from "@/lib/logger";
import { BookingFlow, type RoomStay } from "@/components/guest/booking-flow";
import { OpeningGate } from "@/components/guest/opening";
import { pageMetadata } from "@/components/guest/metadata";
import { localizeAddon, localizeRoom } from "@/components/guest/lib";
import { bookingFormHref, parseRoomPicks, parseSearchQuery, searchParamsFor } from "@/components/guest/schemas";
import { createBookingAction, getQuotesAction } from "../[slug]/actions";

// The booking form for several rooms (/book/rooms?checkin&checkout&rooms=…).
// One room has its own page, /book/[slug]. Rooms that cannot be booked as they
// stand go back to the results page, which marks them.

export const dynamic = "force-dynamic";

type Props = { params: { locale: string }; searchParams: Record<string, string | string[] | undefined> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  const t = await getTranslations({ locale, namespace: "meta" });
  return pageMetadata({ locale, path: "/book/rooms", title: t("bookTitle"), description: t("bookDescription"), noIndex: true });
}

export default async function BookRoomsPage({ params, searchParams }: Props) {
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  setRequestLocale(locale);
  const [settings, roomTypes, t] = await Promise.all([getPublicSettings(), getRoomTypes(), getTranslations("booking")]);
  const { query, fallback } = parseSearchQuery(
    searchParams,
    { maxNights: settings.booking.max_nights, maxAdvanceDays: settings.booking.max_advance_days },
    muscatToday(),
  );
  const maxRooms = maxRoomsOf(settings.booking);
  const { rooms: picks } = parseRoomPicks(searchParams);
  const types = picks.map((p) => roomTypes.find((rt) => rt.slug === p.slug));
  const back = { pathname: "/book", query: searchParamsFor(query, picks) };
  if (fallback || picks.length === 0 || picks.length > maxRooms || types.some((rt) => !rt)) redirect({ href: back, locale });
  if (picks.length === 1) redirect({ href: bookingFormHref(query, picks), locale });

  const rooms: RoomStay[] = await Promise.all(
    picks.map(async (p, i) => {
      const rt = types[i]!;
      const res = await getQuote({ roomTypeId: rt.id, checkIn: query.checkin, checkOut: query.checkout, adults: p.adults, children: p.children });
      if (res.error !== null) throw new Error(`bk_quote failed: ${res.error}`);
      return { room: localizeRoom(rt, locale), adults: p.adults, children: p.children, quote: res.quote };
    }),
  );
  const bookable = rooms.every(({ room, quote }, i) => {
    const nth = rooms.slice(0, i + 1).filter((r) => r.room.id === room.id).length;
    return quote.web_available_count >= nth && quote.nights >= quote.min_stay && quote.fits_capacity;
  });
  if (!bookable) redirect({ href: back, locale });

  // Add-ons are optional extras: if the catalogue is unavailable the rooms can still be booked.
  let addons: ReturnType<typeof localizeAddon>[] = [];
  try {
    addons = (await getAddons()).map((a) => localizeAddon(a, locale));
  } catch (err) {
    logger.warn("guest.book", "add-ons unavailable", { error: err instanceof Error ? err.message : String(err) });
  }

  return (
    <div className="g-page pb-24 max-lg:pt-[calc(var(--g-header)+1.25rem)] sm:pb-32">
      <div className="g-container">
        {/* On a phone the stay itself is the headline: the form starts at the top of the screen. */}
        <h1 className="g-h2 max-lg:sr-only">{t("title")}</h1>
        <div className="lg:mt-9">
          <BookingFlow
            // Another set of rooms is another form; what was typed comes back from the draft.
            key={encodePicks(picks)}
            locale={locale}
            checkin={query.checkin}
            checkout={query.checkout}
            rooms={rooms}
            maxRooms={maxRooms}
            taxes={settings.taxes}
            times={settings.times}
            cancellationPolicy={locale === "ar" ? settings.cancellation.policy_ar : settings.cancellation.policy_en}
            maxAdvanceDays={settings.booking.max_advance_days}
            whatsapp={settings.contact.whatsapp}
            addons={addons}
            actions={{ getQuotes: getQuotesAction, createBooking: createBookingAction }}
          />
        </div>
      </div>
      <OpeningGate />
    </div>
  );
}
