"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { useRouter, type Locale } from "@/i18n/routing";
import { formatLongDate } from "@/lib/booking-engine/dates";
import { addDays, nightsBetween } from "@/lib/booking-engine/pricing";
import { cn } from "@/lib/utils";
import { n } from "./lib";
import { DateCell } from "./date-cell";
import { GuestCount, type GuestLimit } from "./guest-count";
import { searchParamsFor, type SearchQuery } from "./schemas";

// The current search as a slim bar in the language of the booking bar: white,
// hairline cells, serif values. Every cell is the control itself: tap a date
// and the phone's own date picker opens, tap minus or plus for the guests. The
// rooms and prices below follow by themselves, so there is no
// button (owner, 25 Dec 2026).

/** Wait for the choice to settle (month and year wheels, typed dates) before asking for rooms. */
const APPLY_DELAY_MS = 600;

const keyOf = (q: SearchQuery) => [q.checkin, q.checkout, q.adults, q.children].join("|");

export function SearchSummary({
  query,
  locale,
  today,
  maxNights,
  maxAdvanceDays,
}: {
  query: SearchQuery;
  locale: Locale;
  /** Muscat "today" from the server. */
  today: string;
  maxNights: number;
  maxAdvanceDays: number;
}) {
  const t = useTranslations("widget");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [stay, setStay] = useState(query);
  const [limit, setLimit] = useState<GuestLimit | null>(null);
  const shown = keyOf(query);
  /** The last search this bar asked for, or was given by the page. */
  const asked = useRef(shown);

  // The page moved to other dates by itself (a "nearby dates" link, Back): follow it.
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
      startTransition(() => router.replace({ pathname: "/book", query: searchParamsFor(stay) }, { scroll: false }));
    }, APPLY_DELAY_MS);
    return () => clearTimeout(timer);
  }, [stay, router]);

  const nights = nightsBetween(stay.checkin, stay.checkout);
  const maxCheckIn = addDays(today, maxAdvanceDays);
  const minCheckOut = addDays(stay.checkin, 1);
  const maxCheckOut = addDays(stay.checkin, maxNights);

  function changeCheckIn(value: string) {
    if (!value) return;
    const checkin = value < today ? today : value > maxCheckIn ? maxCheckIn : value;
    // Keep the same length of stay when possible.
    setStay((s) => ({ ...s, checkin, checkout: addDays(checkin, Math.min(Math.max(nightsBetween(s.checkin, s.checkout), 1), maxNights)) }));
  }

  function changeCheckOut(value: string) {
    if (!value) return;
    const checkout = value < minCheckOut ? minCheckOut : value > maxCheckOut ? maxCheckOut : value;
    setStay((s) => ({ ...s, checkout }));
  }

  function changeGuests(guests: Partial<Pick<SearchQuery, "adults" | "children">>) {
    setLimit(null);
    setStay((s) => ({ ...s, ...guests }));
  }

  return (
    <div id="availability" role="group" aria-label={t("title")} className="g-card overflow-hidden">
      <div className="grid grid-cols-2 divide-ink-line lg:grid-cols-[1fr_1fr_auto_auto_auto] lg:divide-x rtl:lg:divide-x-reverse">
        <DateCell label={t("checkIn")} text={formatLongDate(stay.checkin, locale)} value={stay.checkin} min={today} max={maxCheckIn} onChange={changeCheckIn} className="border-b lg:border-b-0" />
        <DateCell label={t("checkOut")} text={formatLongDate(stay.checkout, locale)} value={stay.checkout} min={minCheckOut} max={maxCheckOut} onChange={changeCheckOut} className="border-b border-s lg:border-b-0 lg:border-s-0" />
        <GuestCount kind="adults" value={stay.adults} onChange={(adults) => changeGuests({ adults })} onLimit={setLimit} column className="sm:col-span-1" />
        <GuestCount kind="children" value={stay.children} onChange={(children) => changeGuests({ children })} onLimit={setLimit} column className="border-t border-ink-line sm:col-span-1 sm:border-s sm:border-t-0 lg:border-s-0" />
        <p className="col-span-2 flex min-h-11 items-center justify-between gap-3 border-t border-ink-line px-5 py-2 text-sm text-ink-mute tabular-nums sm:px-6 lg:col-span-1 lg:min-w-[8rem] lg:justify-center lg:border-t-0" aria-live="polite">
          <span className="shrink-0">{t("nights", { count: nights, n: n(nights) })}</span>
          {/* Always in the layout, so nothing moves while the rooms are being looked up. */}
          <span className={cn("transition-opacity duration-300", !pending && "opacity-0")}>
            <Loader2 className={cn("h-3.5 w-3.5", pending && "animate-spin")} aria-hidden="true" />
            {pending && <span className="sr-only">{t("searching")}</span>}
          </span>
        </p>
      </div>
      <p role="status" className={cn(limit && "border-t border-ink-line px-5 py-2.5 text-sm font-semibold text-gold-800 sm:px-6")}>
        {limit && t(limit === "max" ? "limitMax" : "limitMin")}
      </p>
    </div>
  );
}
