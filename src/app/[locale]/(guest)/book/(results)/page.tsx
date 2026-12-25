import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, Check } from "lucide-react";
import { Link, isLocale, type Locale } from "@/i18n/routing";
import { getRoomTypes, searchAvailability } from "@/lib/bk/catalogue";
import { getPublicSettings } from "@/lib/bk/settings";
import { formatLongDate, muscatToday } from "@/lib/booking-engine/dates";
import { addDays, nightsBetween, quoteFromNightly } from "@/lib/booking-engine/pricing";
import type { AvailabilityRow } from "@/lib/bk/types";
import { cn } from "@/lib/utils";
import { StayPrice } from "@/components/guest/price-summary";
import { GoogleRating } from "@/components/guest/google-rating";
import { PhotoSwiper } from "@/components/guest/photo-swiper";
import { Reveal } from "@/components/guest/reveal";
import { SearchSummary } from "@/components/guest/search-summary";
import { pageMetadata } from "@/components/guest/metadata";
import { localizeRoom, n, waLink } from "@/components/guest/lib";
import { parseSearchQuery, searchParamsFor, type SearchQuery } from "@/components/guest/schemas";

export const dynamic = "force-dynamic";

type Props = { params: { locale: string }; searchParams: Record<string, string | string[] | undefined> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  const t = await getTranslations({ locale, namespace: "meta" });
  return pageMetadata({ locale, path: "/book", title: t("bookTitle"), description: t("bookDescription"), noIndex: true });
}

export default async function BookPage({ params, searchParams }: Props) {
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  setRequestLocale(locale);
  const [t, tc, tChat, tRooms, settings, roomTypes] = await Promise.all([
    getTranslations("search"),
    getTranslations("common"),
    getTranslations("chat"),
    getTranslations("rooms"),
    getPublicSettings(),
    getRoomTypes(),
  ]);
  const today = muscatToday();
  const { query, fallback } = parseSearchQuery(
    searchParams,
    { maxNights: settings.booking.max_nights, maxAdvanceDays: settings.booking.max_advance_days },
    today
  );
  const nights = nightsBetween(query.checkin, query.checkout);
  const result = await searchAvailability(query.checkin, query.checkout, query.adults, query.children);
  const rows = new Map<string, AvailabilityRow>((result.rows ?? []).map((r) => [r.room_type_id, r]));
  const rooms = roomTypes.map((rt) => ({ room: localizeRoom(rt, locale), avail: rows.get(rt.id) ?? null }));
  const canBook = (a: AvailabilityRow | null) => !!a && a.available_count > 0 && a.min_stay_ok && a.fits_capacity;
  // What the guest can book comes first; the rest waits in a short list below.
  const bookable = rooms.filter((r) => canBook(r.avail));
  const others = rooms.filter((r) => !canBook(r.avail));
  const nothing = result.error === null && bookable.length === 0;
  // Rooms are free, only none is large enough for the whole group.
  const tooSmall = nothing && rooms.some((r) => r.avail && r.avail.available_count > 0 && r.avail.min_stay_ok);
  const guests = t("guestsSummary", { adults: query.adults, a: n(query.adults), children: query.children, c: n(query.children) });
  const askForRooms = waLink(
    settings.contact.whatsapp,
    tChat("helloRooms", {
      about: [tChat("dates", { from: formatLongDate(query.checkin, locale), to: formatLongDate(query.checkout, locale) }), tChat("guests", { adults: query.adults, a: n(query.adults), children: query.children, c: n(query.children) })].join(locale === "ar" ? "، " : ", "),
    })
  );
  const shifts = nothing && !tooSmall ? await nearbyWithRooms(query, today, settings.booking.max_advance_days, canBook) : [];

  return (
    <div className="g-page pb-24 sm:pb-32">
      <div className="g-container">
        <Reveal>
          <p className="g-eyebrow-gold">{t("eyebrow")}</p>
          <h1 className="g-h1 mt-5">{t("title")}</h1>
        </Reveal>

        <Reveal delay={120} className="mt-8 sm:mt-10">
          <SearchSummary query={query} locale={locale} today={today} maxNights={settings.booking.max_nights} maxAdvanceDays={settings.booking.max_advance_days} />
        </Reveal>

        {fallback && (
          <p role="status" className="g-note mt-4">
            {t("invalidParams")}
          </p>
        )}

        {result.error && (
          <p role="alert" className="g-note-red mt-4">
            {t(`errors.${result.error}`, { n: n(settings.booking.max_nights) })}
          </p>
        )}

        {!result.error && (
          <>
            <Reveal delay={200} className="mt-14 flex flex-wrap items-end justify-between gap-x-10 gap-y-5 border-t border-ink-line pt-10 sm:mt-16">
              <div className="max-w-2xl">
                <h2 className="g-h2">{tooSmall ? t("noFitTitle") : nothing ? t("noResultsTitle") : t("resultsTitle")}</h2>
                <p className="g-body mt-4">
                  {tooSmall ? t("noFitBody", { guests }) : nothing ? t("noResultsBody") : t("resultsIntro", { nights: tc("nights", { count: nights, n: n(nights) }), guests })}
                </p>
                {tooSmall && (
                  <a href={askForRooms} target="_blank" rel="noopener noreferrer" className="g-btn-primary mt-7">
                    {t("noFitCta")}
                  </a>
                )}
              </div>
              {!nothing && (
                <div className="flex flex-col items-start gap-2">
                  <p className="g-note-green g-note-inline">
                    <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t("payAtHotel")}</span>
                  </p>
                  <GoogleRating />
                </div>
              )}
            </Reveal>

            {nothing && !tooSmall && (
              <Reveal className="g-card mt-8 p-6 sm:p-8">
                {shifts.length > 0 && <h3 className="g-h3">{t("tryDates")}</h3>}
                <ul className={shifts.length > 0 ? "mb-6 mt-5 flex flex-wrap gap-3" : "hidden"}>
                  {shifts.map(({ d, q }) => (
                    <li key={d}>
                      <Link href={{ pathname: "/book", query: searchParamsFor(q) }} className="g-btn-outline g-btn-sm">
                        {d < 0 ? t("shiftEarlier", { n: Math.abs(d), d: n(Math.abs(d)) }) : t("shiftLater", { n: d, d: n(d) })}
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="g-body">
                  {t("contactForHelp")}{" "}
                  <a href={waLink(settings.contact.whatsapp)} target="_blank" rel="noopener noreferrer" className="g-inline">
                    {tc("whatsapp")}
                  </a>
                </p>
              </Reveal>
            )}

            {bookable.length > 0 && (
              <ul className="mt-8 space-y-6">
                {bookable.map(({ room, avail }, i) => {
                  const quote = avail ? quoteFromNightly(avail.nightly, settings.taxes) : null;
                  const fewLeft = avail && avail.available_count <= 3;
                  // One quiet line of facts under the tagline: who it sleeps, then size, beds and view.
                  const facts = [
                    t("capacity", { adults: room.maxAdults, a: n(room.maxAdults), children: room.maxChildren, c: n(room.maxChildren) }),
                    room.sizeSqm ? tRooms("sizeSqm", { n: n(room.sizeSqm) }) : null,
                    room.bed || null,
                    room.view || null,
                  ].filter(Boolean);
                  return (
                    <Reveal as="li" key={room.id} delay={Math.min(i, 3) * 80} className="g-card overflow-hidden">
                      <div className="grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-cols-[minmax(0,4fr)_minmax(0,5fr)_minmax(0,3.4fr)]">
                        <PhotoSwiper
                          images={room.images}
                          name={room.name}
                          priority={i === 0}
                          sizes="(min-width: 1024px) 420px, (min-width: 768px) 42vw, 100vw"
                          className="aspect-[4/3] rounded-none md:aspect-auto md:min-h-[260px]"
                        >
                          {fewLeft && avail && (
                            <span className="g-tag-gold absolute start-4 top-4">{t("leftOnly", { count: avail.available_count, n: n(avail.available_count) })}</span>
                          )}
                        </PhotoSwiper>

                        <div className="flex flex-col p-6 sm:p-8">
                          <h3 className="g-h3">
                            <Link
                              href={`/rooms/${room.slug}`}
                              className="rounded-sm transition-colors duration-300 hover:text-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500"
                            >
                              {room.name}
                            </Link>
                          </h3>
                          {room.tagline && <p className="g-body mt-3">{room.tagline}</p>}
                          <p className="g-small mt-4">{facts.join(" · ")}</p>
                          {avail && avail.min_stay > 1 && <p className="g-small mt-3">{t("minStay", { count: avail.min_stay, n: n(avail.min_stay) })}</p>}
                        </div>

                        <div className="flex flex-col border-t border-ink-line bg-paper-100 p-6 sm:p-8 md:col-span-2 lg:col-span-1 lg:border-s lg:border-t-0">
                          {quote ? <StayPrice quote={quote} /> : null}
                          <div className="mt-auto pt-6">
                            <Link href={{ pathname: `/book/${room.slug}`, query: searchParamsFor(query) }} className="g-btn-primary w-full">
                              {t("select")}
                              <ArrowRight className="g-btn-arrow" aria-hidden="true" />
                            </Link>
                          </div>
                        </div>
                      </div>
                    </Reveal>
                  );
                })}
              </ul>
            )}

            {/* Not for this stay: one slim row each, no price (owner, 25 Dec), so they never stand before a free room. */}
            {others.length > 0 && (
              <Reveal as="section" className="mt-12" aria-labelledby="other-rooms-title">
                <h2 id="other-rooms-title" className="g-h4">
                  {t("otherTitle")}
                </h2>
                <ul className="g-list mt-5">
                  {others.map(({ room, avail }) => {
                    const soldOut = !avail || avail.available_count <= 0;
                    const minStayFail = !soldOut && !avail.min_stay_ok;
                    return (
                      <li key={room.id} className="g-list-row flex items-center gap-4 sm:gap-6">
                        <div className="g-frame h-16 w-20 shrink-0 sm:h-[4.5rem] sm:w-24">
                          <Image src={room.images[0]} alt="" fill sizes="96px" className={cn("object-cover", soldOut && "grayscale")} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="text-base font-semibold leading-snug text-ink">
                            <Link href={`/rooms/${room.slug}`} className="rounded-sm transition-colors duration-300 hover:text-ink-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-500">
                              {room.name}
                            </Link>
                          </h3>
                          <p className="g-small mt-1">
                            {soldOut
                              ? t("soldOut")
                              : minStayFail
                                ? t("minStayBody", { count: avail.min_stay, n: n(avail.min_stay) })
                                : `${t("tooSmall")} · ${tRooms("sleepsShort", { a: n(room.maxAdults), c: n(room.maxChildren), adults: room.maxAdults, children: room.maxChildren })}`}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Reveal>
            )}
            <p className="g-small mt-8">{t("weekendNote")}</p>
          </>
        )}
      </div>
    </div>
  );
}

/** The nearest days, earlier or later, on which the same stay has a room for this group: every button leads to a free room. */
async function nearbyWithRooms(query: SearchQuery, today: string, maxAdvance: number, canBook: (a: AvailabilityRow) => boolean): Promise<{ d: number; q: SearchQuery }[]> {
  const candidates = [-1, 1, -2, 2, -3, 3, 4, 5, 6, 7].map((d) => ({ d, q: shiftQuery(query, d, today, maxAdvance) })).filter((s): s is { d: number; q: SearchQuery } => s.q !== null);
  const found = await Promise.all(
    candidates.map(async (s) => {
      const r = await searchAvailability(s.q.checkin, s.q.checkout, s.q.adults, s.q.children);
      return r.rows?.some(canBook) ? s : null;
    })
  );
  return found
    .filter((s): s is { d: number; q: SearchQuery } => s !== null)
    .slice(0, 4)
    .sort((a, b) => a.d - b.d);
}

function shiftQuery(q: SearchQuery, days: number, today: string, maxAdvance: number): SearchQuery | null {
  const checkin = addDays(q.checkin, days);
  if (checkin < today || checkin > addDays(today, maxAdvance)) return null;
  return { ...q, checkin, checkout: addDays(q.checkout, days) };
}
