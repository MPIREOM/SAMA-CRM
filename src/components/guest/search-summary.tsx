"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { useRouter, type Locale } from "@/i18n/routing";
import { formatLongDate } from "@/lib/booking-engine/dates";
import type { Party, RoomPick } from "@/lib/booking-engine/groups";
import { nightsBetween } from "@/lib/booking-engine/pricing";
import { cn } from "@/lib/utils";
import { n } from "./lib";
import { DateCell } from "./date-cell";
import { StayCalendar } from "./stay-calendar";
import { GuestCount, type GuestLimit } from "./guest-count";
import { searchParamsFor, type SearchQuery } from "./schemas";
import { useStaySearch } from "./stay-search";

// The current search as a slim bar in the language of the booking bar: white,
// hairline cells, serif values. Every cell is the control itself: tap a date
// and the stay calendar opens, tap minus or plus for the guests. The
// rooms and prices below follow by themselves, so there is no
// button (owner, 25 Dec 2026).

/** Guests come in taps on plus: wait for the last one before asking for rooms. Dates are chosen with a button, so they go at once. */
const GUESTS_DELAY_MS = 450;

/** Before the change is painted; on the server there is nothing to do. */
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

const keyOf = (q: SearchQuery) => [q.checkin, q.checkout, q.adults, q.children].join("|");

export function SearchSummary({
  query,
  picks = [],
  next = [],
  locale,
  today,
  maxNights,
  maxAdvanceDays,
  severalRooms,
  answer,
}: {
  query: SearchQuery;
  /** Rooms picked so far and guests still waiting for theirs: they stay while the search changes. */
  picks?: RoomPick[];
  next?: Party[];
  locale: Locale;
  /** Muscat "today" from the server. */
  today: string;
  maxNights: number;
  maxAdvanceDays: number;
  /** One booking may hold more rooms than the ones picked: the guest limit then says so. */
  severalRooms: boolean;
  /** What the results say, read out when a new search is done. */
  answer: string;
}) {
  const t = useTranslations("widget");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [stay, setStay] = useState(query);
  /** Which date the calendar is open for. */
  const [picking, setPicking] = useState<"in" | "out" | null>(null);
  const [limit, setLimit] = useState<GuestLimit | null>(null);
  const shown = keyOf(query);
  /** The last search this bar asked for, or was given by the page. */
  const asked = useRef(shown);
  const delay = useRef(0);
  // From the moment of the choice, not only while the server is asked: the prices below are for another stay.
  const asking = pending || keyOf(stay) !== asked.current;
  const { busy, setAsking } = useStaySearch();
  useBeforePaint(() => {
    setAsking(asking);
    return () => setAsking(false);
  }, [asking, setAsking]);
  const searched = useRef(false);
  if (busy) searched.current = true;

  // The page moved to other dates by itself (a "nearby dates" link, Back): follow it.
  const carried = useRef({ picks, next });
  carried.current = { picks, next };
  const latest = useRef(query);
  latest.current = query;
  useEffect(() => {
    if (shown === asked.current) return;
    asked.current = shown;
    setStay(latest.current);
  }, [shown]);

  useEffect(() => {
    const wanted = keyOf(stay);
    if (wanted === asked.current) return;
    const timer = setTimeout(() => {
      asked.current = wanted;
      startTransition(() => router.replace({ pathname: "/book", query: searchParamsFor(stay, carried.current.picks, carried.current.next) }, { scroll: false }));
    }, delay.current);
    return () => clearTimeout(timer);
  }, [stay, router]);

  const nights = nightsBetween(stay.checkin, stay.checkout);

  function changeGuests(guests: Partial<Pick<SearchQuery, "adults" | "children">>) {
    setLimit(null);
    delay.current = GUESTS_DELAY_MS;
    setStay((s) => ({ ...s, ...guests }));
  }

  return (
    <div id="availability" role="group" aria-label={t("title")} className="g-card overflow-hidden">
      <div className="grid grid-cols-2 divide-ink-line lg:grid-cols-[1fr_1fr_auto_auto_auto] lg:divide-x rtl:lg:divide-x-reverse">
        <DateCell label={t("checkIn")} text={formatLongDate(stay.checkin, locale)} open={picking === "in"} onOpen={() => setPicking("in")} className="border-b lg:border-b-0" />
        <DateCell label={t("checkOut")} text={formatLongDate(stay.checkout, locale)} open={picking === "out"} onOpen={() => setPicking("out")} className="border-b border-s lg:border-b-0 lg:border-s-0" />
        <GuestCount kind="adults" value={stay.adults} onChange={(adults) => changeGuests({ adults })} onLimit={setLimit} column className="sm:col-span-1" />
        <GuestCount kind="children" value={stay.children} onChange={(children) => changeGuests({ children })} onLimit={setLimit} column className="border-t border-ink-line sm:col-span-1 sm:border-s sm:border-t-0 lg:border-s-0" />
        <p className="col-span-2 flex min-h-11 items-center justify-between gap-3 border-t border-ink-line px-5 py-2 text-sm text-ink-mute tabular-nums sm:px-6 lg:col-span-1 lg:min-w-[8rem] lg:justify-center lg:border-t-0" aria-live="polite">
          <span className="shrink-0">{t("nights", { count: nights, n: n(nights) })}</span>
          {/* Always in the layout, so nothing moves while the rooms are being looked up. */}
          <span className={cn("transition-opacity duration-300", !busy && "opacity-0")} aria-hidden="true">
            {t("searching")}
          </span>
        </p>
      </div>
      <p role="status" className="sr-only">
        {busy ? t("searching") : searched.current ? answer : ""}
      </p>
      <p role="status" className={cn(limit && "border-t border-ink-line px-5 py-2.5 text-sm font-semibold text-gold-800 sm:px-6")}>
        {limit && t(limit === "max" ? (severalRooms ? "limitMaxRooms" : "limitMax") : "limitMin")}
      </p>
      <StayCalendar
        open={picking !== null}
        onClose={() => setPicking(null)}
        pick={picking ?? "in"}
        checkIn={stay.checkin}
        checkOut={stay.checkout}
        onChange={(checkin, checkout) => {
          delay.current = 0;
          setStay((s) => ({ ...s, checkin, checkout }));
        }}
        adults={stay.adults}
        childCount={stay.children}
        today={today}
        maxNights={maxNights}
        maxAdvanceDays={maxAdvanceDays}
      />
    </div>
  );
}
