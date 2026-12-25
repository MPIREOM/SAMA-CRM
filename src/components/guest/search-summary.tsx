"use client";

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, Loader2 } from "lucide-react";
import { useRouter, type Locale } from "@/i18n/routing";
import { formatLongDate } from "@/lib/booking-engine/dates";
import { addDays, nightsBetween } from "@/lib/booking-engine/pricing";
import { cn } from "@/lib/utils";
import { n } from "./lib";
import { MAX_ADULTS, MAX_CHILDREN, searchParamsFor, type SearchQuery } from "./schemas";

// The current search as a slim bar in the language of the booking bar: white,
// hairline cells, serif values. Every cell is the control itself: tap a date
// and the phone's own date picker opens, tap adults or children and the list
// opens. The rooms and prices below follow by themselves, so there is no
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

  return (
    <div id="availability" role="group" aria-label={t("title")} className="g-card">
      <div className="grid grid-cols-2 divide-ink-line md:grid-cols-[1.2fr_1.2fr_0.8fr_0.8fr_auto] md:divide-x rtl:md:divide-x-reverse">
        <DateCell label={t("checkIn")} text={formatLongDate(stay.checkin, locale)} value={stay.checkin} min={today} max={maxCheckIn} onChange={changeCheckIn} className="border-b md:border-b-0" />
        <DateCell label={t("checkOut")} text={formatLongDate(stay.checkout, locale)} value={stay.checkout} min={minCheckOut} max={maxCheckOut} onChange={changeCheckOut} className="border-b border-s md:border-b-0 md:border-s-0" />
        <CountCell label={t("adults")} value={stay.adults} from={1} to={MAX_ADULTS} onChange={(adults) => setStay((s) => ({ ...s, adults }))} />
        <CountCell label={t("children")} value={stay.children} from={0} to={MAX_CHILDREN} onChange={(children) => setStay((s) => ({ ...s, children }))} className="border-s md:border-s-0" />
        <p className="col-span-2 flex min-h-9 items-center justify-between gap-3 border-t border-ink-line px-4 py-2 text-xs text-ink-mute tabular-nums sm:px-5 sm:text-sm md:col-span-1 md:min-w-[8rem] md:justify-center md:border-t-0" aria-live="polite">
          <span className="shrink-0">{t("nights", { count: nights, n: n(nights) })}</span>
          {/* Always in the layout, so nothing moves while the rooms are being looked up. */}
          <span className={cn("transition-opacity duration-300", !pending && "opacity-0")}>
            <Loader2 className={cn("h-3.5 w-3.5", pending && "animate-spin")} aria-hidden="true" />
            {pending && <span className="sr-only">{t("searching")}</span>}
          </span>
        </p>
      </div>
    </div>
  );
}

const CELL = "relative flex min-w-0 flex-col justify-center gap-1.5 border-ink-line px-4 py-3.5 transition-colors duration-300 hover:bg-paper-100 sm:px-5";
/** The native control lies over the whole cell: the cell shows the value, the control takes the tap, the keys and the screen reader. */
const CONTROL = "peer absolute inset-0 h-full w-full min-w-0 cursor-pointer appearance-none text-base opacity-0";

function Cell({ id, label, text, textClassName, className, children }: { id: string; label: string; text: string; textClassName?: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn(CELL, className)}>
      <span className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="g-eyebrow">
          {label}
        </label>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-mute" aria-hidden="true" />
      </span>
      {/* A size down on narrow phones, so a full date keeps to one line. */}
      <span className={cn("g-h4 text-[1.25rem] leading-none tabular-nums min-[420px]:text-[1.375rem]", textClassName)} aria-hidden="true">
        {text}
      </span>
      {children}
      <span className="pointer-events-none absolute inset-0 rounded-[4px] ring-inset ring-gold-500 peer-focus-visible:ring-2" aria-hidden="true" />
    </div>
  );
}

function DateCell({
  label,
  text,
  value,
  min,
  max,
  onChange,
  className,
}: {
  label: string;
  text: string;
  value: string;
  min: string;
  max: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const id = useId();
  const openPicker = (el: HTMLInputElement) => {
    try {
      el.showPicker();
    } catch {
      // Older browsers: the field still takes the arrow keys and typed dates.
    }
  };
  return (
    <Cell id={id} label={label} text={text} className={className}>
      <input
        id={id}
        type="date"
        required
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        // Phones open their picker on a tap. With a mouse only the small calendar icon does, and it is not visible here.
        onClick={(e) => {
          if (window.matchMedia("(pointer: fine)").matches) openPicker(e.currentTarget);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          openPicker(e.currentTarget);
        }}
        className={CONTROL}
      />
    </Cell>
  );
}

function CountCell({ label, value, from, to, onChange, className }: { label: string; value: number; from: number; to: number; onChange: (value: number) => void; className?: string }) {
  const id = useId();
  return (
    <Cell id={id} label={label} text={n(value)} textClassName="lining-nums" className={className}>
      <select id={id} value={value} onChange={(e) => onChange(parseInt(e.target.value, 10))} className={CONTROL}>
        {Array.from({ length: to - from + 1 }, (_, i) => from + i).map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </select>
    </Cell>
  );
}
