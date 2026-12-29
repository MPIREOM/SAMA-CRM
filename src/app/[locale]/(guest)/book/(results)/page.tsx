import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, Check } from "lucide-react";
import { Link, isLocale, type Locale } from "@/i18n/routing";
import { getRoomTypes, searchAvailability } from "@/lib/bk/catalogue";
import { getOffers, getPublicSettings } from "@/lib/bk/settings";
import { formatLongDate, muscatToday } from "@/lib/booking-engine/dates";
import { maxRoomsOf, splitParty, type RoomPick } from "@/lib/booking-engine/groups";
import { cheapestFirst, currentOffers, offerFor, quoteWithOffer } from "@/lib/booking-engine/offers";
import { addDays, nightsBetween, quoteFromNightly } from "@/lib/booking-engine/pricing";
import type { AvailabilityRow } from "@/lib/bk/types";
import { cn } from "@/lib/utils";
import { ChosenRooms, type ChosenRoom } from "@/components/guest/chosen-rooms";
import { StayPrice } from "@/components/guest/price-summary";
import { GoogleRating } from "@/components/guest/google-rating";
import { OfferNotes } from "@/components/guest/offer-notes";
import { PhotoSwiper } from "@/components/guest/photo-swiper";
import { Reveal } from "@/components/guest/reveal";
import { SelectLink } from "@/components/guest/select-link";
import { RoomList, StayLink, StayResults, StaySearch } from "@/components/guest/stay-search";
import { SearchSummary } from "@/components/guest/search-summary";
import { pageMetadata } from "@/components/guest/metadata";
import { localizeRoom, n, waLink } from "@/components/guest/lib";
import { bookingFormHref, parseRoomPicks, parseSearchQuery, searchParamsFor, type SearchQuery } from "@/components/guest/schemas";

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
  const [t, tc, tChat, tRooms, settings, roomTypes, offers] = await Promise.all([
    getTranslations("search"),
    getTranslations("common"),
    getTranslations("chat"),
    getTranslations("rooms"),
    getPublicSettings(),
    getRoomTypes(),
    getOffers(),
  ]);
  const today = muscatToday();
  const { query, fallback } = parseSearchQuery(
    searchParams,
    { maxNights: settings.booking.max_nights, maxAdvanceDays: settings.booking.max_advance_days },
    today
  );
  const nights = nightsBetween(query.checkin, query.checkout);
  const result = await searchAvailability(query.checkin, query.checkout, query.adults, query.children);
  const maxRooms = maxRoomsOf(settings.booking);
  // Several rooms in one booking: the ones picked so far travel in the address
  // and take their share of what is free.
  const carried = parseRoomPicks(searchParams);
  const known = new Map(roomTypes.map((rt) => [rt.slug, rt]));
  const picks = carried.rooms.filter((p) => known.has(p.slug));
  const next = picks.length + carried.next.length < maxRooms ? carried.next : [];
  const roomNo = picks.length + 1;
  const adding = picks.length > 0 || next.length > 0;
  const full = picks.length >= maxRooms;
  const rows = new Map<string, AvailabilityRow>((result.rows ?? []).map((r) => [r.room_type_id, r]));
  const picksFit = (all: Map<string, AvailabilityRow>) => picksFree(picks, known, all).every((ok) => ok);
  const free = picksFree(picks, known, rows);
  const chosen: ChosenRoom[] = picks.map((p, i) => ({ ...p, room: localizeRoom(known.get(p.slug)!, locale), free: free[i] }));
  const allFree = free.every(Boolean);
  const rooms = roomTypes.map((rt) => {
    const row = rows.get(rt.id);
    const taken = picks.filter((p) => p.slug === rt.slug).length;
    return { room: localizeRoom(rt, locale), taken, avail: row ? { ...row, available_count: Math.max(0, row.available_count - taken) } : null };
  });
  const canBook = (a: AvailabilityRow | null) => !!a && a.available_count > 0 && a.min_stay_ok && a.fits_capacity;
  /** The offer that counts for a room on these dates, or null; the booking form asks the database for the same price. */
  const offerOn = (a: AvailabilityRow) =>
    offerFor(offers, { slug: a.slug, checkIn: query.checkin, checkOut: query.checkout, subtotal: a.nightly.reduce((s, x) => s + x.rate, 0), taxes: settings.taxes, bookedOn: today });
  // What the guest can book comes first, the lowest price on top as the calendar
  // promised (owner, 29 Dec); the rest waits in a short list below.
  const bookable = cheapestFirst(
    rooms.flatMap(({ room, avail }) => {
      if (!avail || !canBook(avail)) return [];
      const offer = offerOn(avail);
      return [{ room, avail, offer, quote: quoteWithOffer(avail.nightly, settings.taxes, offer) }];
    })
  );
  const others = rooms.filter((r) => !canBook(r.avail));
  const nothing = result.error === null && !full && bookable.length === 0;
  // Rooms are free, only none is large enough for the whole group.
  const tooSmall = nothing && rooms.some((r) => r.avail && r.avail.available_count > 0 && r.avail.min_stay_ok);
  // … so offer the same guests two rooms, each within what is free.
  const parties = tooSmall
    ? splitParty(
        query,
        rooms.filter((r) => r.avail && r.avail.available_count > 0 && r.avail.min_stay_ok).map((r) => r.room),
        maxRooms - picks.length - next.length
      )
    : null;
  const guests = t("guestsSummary", { adults: query.adults, a: n(query.adults), children: query.children, c: n(query.children) });
  const askForRooms = waLink(
    settings.contact.whatsapp,
    tChat("helloRooms", {
      about: [tChat("dates", { from: formatLongDate(query.checkin, locale), to: formatLongDate(query.checkout, locale) }), tChat("guests", { adults: query.adults, a: n(query.adults), children: query.children, c: n(query.children) })].join(locale === "ar" ? "، " : ", "),
    })
  );
  const shifts = nothing && !tooSmall ? await nearbyWithRooms(query, today, settings.booking.max_advance_days, (found) => {
    const all = new Map(found.map((r) => [r.room_type_id, r]));
    const taken = (r: AvailabilityRow) => picks.filter((p) => known.get(p.slug)?.id === r.room_type_id).length;
    return picksFit(all) && found.some((r) => canBook({ ...r, available_count: r.available_count - taken(r) }));
  }) : [];
  /** After this room: the next guests choose theirs, or the booking form. */
  const selectHref = (slug: string) => {
    const now = [...picks, { slug, adults: query.adults, children: query.children }];
    return next.length > 0 ? { pathname: "/book", query: searchParamsFor({ ...query, ...next[0] }, now, next.slice(1)) } : bookingFormHref(query, now);
  };

  const heading = result.error
    ? t(`errors.${result.error}`, { n: n(settings.booking.max_nights) })
    : full
      ? t("maxRoomsTitle")
      : tooSmall
        ? t("noFitTitle")
        : nothing
          ? t("noResultsTitle")
          : adding
            ? t("chooseRoom", { n: n(roomNo) })
            : t("resultsTitle");

  return (
    <div className="g-page pb-24 sm:pb-32">
      <div className="g-container">
        <StaySearch>
          {/* The title and the bar stand where loading.tsx already showed them: no second entrance. */}
          <p className="g-eyebrow-gold">{t("eyebrow")}</p>
          <h1 className="g-h1 mt-5">{t("title")}</h1>

          <div className="mt-8 sm:mt-10">
            <SearchSummary query={query} picks={picks} next={next} locale={locale} today={today} maxNights={settings.booking.max_nights} maxAdvanceDays={settings.booking.max_advance_days} severalRooms={roomNo + next.length < maxRooms} answer={heading} />
          </div>

          <StayResults>
            {picks.length > 0 && !result.error && (
              <Reveal delay={160} className="mt-6">
                <ChosenRooms rooms={chosen} query={query} next={next}>
                  {allFree && next.length === 0 && (
                    <Link href={bookingFormHref(query, picks)} className={full ? "g-btn-primary g-btn-sm" : "g-btn-outline g-btn-sm"}>
                      {t("continueRooms", { rooms: tc("rooms", { count: picks.length, n: n(picks.length) }) })}
                    </Link>
                  )}
                </ChosenRooms>
              </Reveal>
            )}

            {fallback && (
              <p role="status" className="g-note mt-4">
                {t("invalidParams")}
              </p>
            )}

            {result.error && (
              <p role="alert" className="g-note-red mt-4">
                {heading}
              </p>
            )}

            {!result.error && (
              <>
                <Reveal className="g-reveal-quick relative mt-14 flex flex-wrap items-end justify-between gap-x-10 gap-y-5 border-t border-ink-line pt-10 sm:mt-16">
                  <span className="g-glide" aria-hidden="true" />
                  <div className="max-w-2xl">
                    <h2 className="g-h2">{heading}</h2>
                    <p className="g-body mt-4" data-fresh="">
                      {full
                        ? t("maxRoomsBody", { rooms: tc("rooms", { count: maxRooms, n: n(maxRooms) }) })
                        : tooSmall
                          ? t(parties ? "noFitTogether" : "noFitBody", { guests, rooms: tc("rooms", { count: parties?.length ?? 2, n: n(parties?.length ?? 2) }) })
                          : nothing
                            ? t("noResultsBody")
                            : t("resultsIntro", { nights: tc("nights", { count: nights, n: n(nights) }), guests })}
                    </p>
                    {!adding && !nothing && maxRooms > 1 && <p className="g-body mt-3">{t("severalHint")}</p>}
                    {parties && (
                      <Link href={{ pathname: "/book", query: searchParamsFor({ ...query, ...parties[0] }, picks, [...parties.slice(1), ...next]) }} className="g-btn-primary mt-7">
                        {t("noFitChoose")}
                        <ArrowRight className="g-btn-arrow" strokeWidth={1.7} aria-hidden="true" />
                      </Link>
                    )}
                    {(tooSmall || full) && (
                      <a href={askForRooms} target="_blank" rel="noopener noreferrer" className={parties || full ? "g-link mt-7 flex w-fit" : "g-btn-primary mt-7"}>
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

                {!full && <OfferNotes offers={currentOffers(offers.list, today)} applied={bookable.map((r) => r.offer?.id ?? "")} query={query} picks={picks} next={next} locale={locale} today={today} maxAdvanceDays={settings.booking.max_advance_days} />}

                {nothing && !tooSmall && (
                  <Reveal className="g-card mt-8 p-6 sm:p-8">
                    {shifts.length > 0 && <h3 className="g-h3">{t("tryDates")}</h3>}
                    <ul className={shifts.length > 0 ? "mb-6 mt-5 flex flex-wrap gap-3" : "hidden"}>
                      {shifts.map(({ d, q }) => (
                        <li key={d}>
                          <StayLink href={{ pathname: "/book", query: searchParamsFor(q, picks, next) }} className="g-btn-outline g-btn-sm">
                            {d < 0 ? t("shiftEarlier", { n: Math.abs(d), d: n(Math.abs(d)) }) : t("shiftLater", { n: d, d: n(d) })}
                          </StayLink>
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

                {!full && bookable.length > 0 && (
                  <RoomList order={bookable.map((r) => r.room.id)} className="mt-10 space-y-12 lg:space-y-14">
                    {bookable.map(({ room, avail, offer, quote }, i) => {
                      const fewLeft = avail.available_count <= 3;
                      // One quiet line of facts under the tagline: who it sleeps, then size, beds and view.
                      const facts = [
                        t("capacity", { adults: room.maxAdults, a: n(room.maxAdults), children: room.maxChildren, c: n(room.maxChildren) }),
                        room.sizeSqm ? tRooms("sizeSqm", { n: n(room.sizeSqm) }) : null,
                        room.bed || null,
                        room.view || null,
                      ].filter(Boolean);
                      return (
                        <Reveal as="li" key={room.id} data-testid="room-result" className="g-reveal-quick">
                          <div className="grid gap-x-8 gap-y-5 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-cols-[minmax(0,4.4fr)_minmax(0,4.6fr)_minmax(0,3.4fr)] lg:gap-x-10">
                            <PhotoSwiper
                              images={room.images}
                              name={room.name}
                              priority={i === 0}
                              sizes="(min-width: 1024px) 420px, (min-width: 768px) 42vw, 100vw"
                              className="g-arch aspect-[5/4] md:min-h-[260px]"
                            >
                              {fewLeft && (
                                <span className="g-tag-gold absolute inset-x-0 top-4 mx-auto w-max" data-fresh="">{t("leftOnly", { count: avail.available_count, n: n(avail.available_count) })}</span>
                              )}
                            </PhotoSwiper>

                            <div className="flex flex-col px-1 md:px-0 md:py-4">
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
                              {avail.min_stay > 1 && <p className="g-small mt-3">{t("minStay", { count: avail.min_stay, n: n(avail.min_stay) })}</p>}
                            </div>

                            <div className="flex flex-col px-1 md:col-span-2 md:px-0 lg:col-span-1 lg:border-s lg:border-ink-line lg:py-4 lg:ps-10">
                              {offer && (
                                <p className="g-tag-gold mb-5 w-fit" data-testid="room-offer" data-fresh="">
                                  {locale === "ar" ? offer.title_ar : offer.title_en}
                                </p>
                              )}
                              <div data-fresh="">
                                <StayPrice quote={quote} before={offer ? quoteFromNightly(avail.nightly, settings.taxes) : undefined} />
                              </div>
                              <div className="mt-auto pt-6" data-keep-clear="" data-fresh="button">
                                <SelectLink href={selectHref(room.slug)} label={t("select")} />
                              </div>
                            </div>
                          </div>
                        </Reveal>
                      );
                    })}
                  </RoomList>
                )}

                {/* Not for this stay: one slim row each, no price (owner, 25 Dec), so they never stand before a free room. */}
                {!full && others.length > 0 && (
                  <Reveal as="section" className="mt-12" aria-labelledby="other-rooms-title">
                    <h2 id="other-rooms-title" className="g-h4">
                      {t("otherTitle")}
                    </h2>
                    <ul className="g-list mt-5">
                      {others.map(({ room, avail, taken }) => {
                        const soldOut = !avail || avail.available_count <= 0;
                        const minStayFail = !soldOut && !avail.min_stay_ok;
                        return (
                          <li key={room.id} className="g-list-row flex items-center gap-4 sm:gap-6">
                            <div className="g-frame h-16 w-20 shrink-0 rounded-[14px] sm:h-[4.5rem] sm:w-24">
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
                                  ? t(taken > 0 ? "noMoreFree" : "soldOut")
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
          </StayResults>
        </StaySearch>
      </div>
    </div>
  );
}

/** For each picked room: is it still free on these dates, long enough a stay and large enough for its guests? */
function picksFree(picks: RoomPick[], types: Map<string, { id: string; max_adults: number; max_children: number }>, rows: Map<string, AvailabilityRow>): boolean[] {
  const used = new Map<string, number>();
  return picks.map((p) => {
    const rt = types.get(p.slug);
    const row = rt ? rows.get(rt.id) : undefined;
    if (!rt || !row) return false;
    const nth = (used.get(rt.id) ?? 0) + 1;
    used.set(rt.id, nth);
    return nth <= row.available_count && row.min_stay_ok && p.adults <= rt.max_adults && p.children <= rt.max_children;
  });
}

/** The nearest days, earlier or later, on which the same stay has a room for this group: every button leads to a free room. */
async function nearbyWithRooms(query: SearchQuery, today: string, maxAdvance: number, works: (rows: AvailabilityRow[]) => boolean): Promise<{ d: number; q: SearchQuery }[]> {
  const candidates = [-1, 1, -2, 2, -3, 3, 4, 5, 6, 7].map((d) => ({ d, q: shiftQuery(query, d, today, maxAdvance) })).filter((s): s is { d: number; q: SearchQuery } => s.q !== null);
  const found = await Promise.all(
    candidates.map(async (s) => {
      const r = await searchAvailability(s.q.checkin, s.q.checkout, s.q.adults, s.q.children);
      return r.rows && works(r.rows) ? s : null;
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
