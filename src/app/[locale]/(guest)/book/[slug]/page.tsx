import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { Link, isLocale, redirect, type Locale } from "@/i18n/routing";
import { getAddons, getQuote, getRoomTypeBySlug } from "@/lib/bk/catalogue";
import { getPublicSettings } from "@/lib/bk/settings";
import { muscatToday } from "@/lib/booking-engine/dates";
import { maxRoomsOf } from "@/lib/booking-engine/groups";
import { logger } from "@/lib/logger";
import { BookingFlow } from "@/components/guest/booking-flow";
import { OpeningGate } from "@/components/guest/opening";
import { Reveal } from "@/components/guest/reveal";
import { pageMetadata } from "@/components/guest/metadata";
import { localizeAddon, localizeRoom, n } from "@/components/guest/lib";
import { parseSearchQuery, searchParamsFor } from "@/components/guest/schemas";
import { createBookingAction, getQuotesAction } from "./actions";

export const dynamic = "force-dynamic";

type Props = { params: { locale: string; slug: string }; searchParams: Record<string, string | string[] | undefined> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  // notFound() here (before streaming starts) gives crawlers a real 404 status.
  const rt = await getRoomTypeBySlug(params.slug);
  if (!rt) notFound();
  const t = await getTranslations({ locale, namespace: "meta" });
  const room = localizeRoom(rt, locale);
  return pageMetadata({ locale, path: `/book/${room.slug}`, title: t("bookRoomTitle", { name: room.name }), description: t("bookDescription"), noIndex: true });
}

export default async function BookRoomPage({ params, searchParams }: Props) {
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  setRequestLocale(locale);
  const [rt, settings, t] = await Promise.all([getRoomTypeBySlug(params.slug), getPublicSettings(), getTranslations("booking")]);
  if (!rt) notFound();
  const room = localizeRoom(rt, locale);

  const { query, fallback } = parseSearchQuery(
    searchParams,
    { maxNights: settings.booking.max_nights, maxAdvanceDays: settings.booking.max_advance_days },
    muscatToday()
  );
  // Broken or missing dates → back to the results page, which explains itself.
  if (fallback) redirect({ href: { pathname: "/book", query: searchParamsFor(query) }, locale });

  const quoteRes = await getQuote({
    roomTypeId: rt.id,
    checkIn: query.checkin,
    checkOut: query.checkout,
    adults: query.adults,
    children: query.children,
  });
  if (quoteRes.error !== null) throw new Error(`bk_quote failed: ${quoteRes.error}`);
  const quote = quoteRes.quote;

  // Add-ons are optional extras: if the catalogue is unavailable the room can still be booked.
  let addons: ReturnType<typeof localizeAddon>[] = [];
  try {
    addons = (await getAddons()).map((a) => localizeAddon(a, locale));
  } catch (err) {
    logger.warn("guest.book", "add-ons unavailable", { error: err instanceof Error ? err.message : String(err) });
  }

  const soldOut = quote.web_available_count <= 0;
  const minStayFail = quote.nights < quote.min_stay;
  const capacityFail = !quote.fits_capacity;
  const bookable = !soldOut && !minStayFail && !capacityFail;

  return (
    <div className={bookable ? "g-page pb-24 max-lg:pt-[calc(var(--g-header)+1.25rem)] sm:pb-32" : "g-page pb-24 sm:pb-32"}>
      <div className="g-container">
        {/* On a phone the stay itself is the headline: the form starts at the top of the screen. */}
        <h1 className={bookable ? "g-h2 max-lg:sr-only" : "g-h2"}>{t("title")}</h1>

        {!bookable ? (
          <Reveal delay={120} className="g-card mt-10 max-w-2xl p-6 sm:p-10">
            <h2 className="g-h3">{soldOut ? t("soldOutTitle") : t("notAvailableTitle")}</h2>
            <p className="g-body mt-4">
              {soldOut
                ? t("soldOutBody", { name: room.name })
                : minStayFail
                  ? t("unavailableReason.min_stay", { count: quote.min_stay, n: n(quote.min_stay) })
                  : t("unavailableReason.capacity", { adults: room.maxAdults, a: n(room.maxAdults), children: room.maxChildren, c: n(room.maxChildren) })}
            </p>
            <Link href={{ pathname: "/book", query: searchParamsFor(query) }} className="g-btn-primary mt-8">
              {t("searchAgain")}
              <ArrowRight className="g-btn-arrow" aria-hidden="true" />
            </Link>
          </Reveal>
        ) : (
          <div className="lg:mt-9">
            <BookingFlow
              locale={locale}
              checkin={query.checkin}
              checkout={query.checkout}
              rooms={[{ room, adults: query.adults, children: query.children, quote }]}
              maxRooms={maxRoomsOf(settings.booking)}
              taxes={settings.taxes}
              times={settings.times}
              cancellationPolicy={locale === "ar" ? settings.cancellation.policy_ar : settings.cancellation.policy_en}
              maxAdvanceDays={settings.booking.max_advance_days}
              whatsapp={settings.contact.whatsapp}
              addons={addons}
              actions={{ getQuotes: getQuotesAction, createBooking: createBookingAction }}
            />
          </div>
        )}
      </div>
      {/* This page opens out of the Select button on the results page. */}
      <OpeningGate />
    </div>
  );
}
