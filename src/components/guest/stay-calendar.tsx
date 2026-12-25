"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { formatLongDate, formatShortDate } from "@/lib/booking-engine/dates";
import { addDays, formatTotal, nightsBetween, roundTotal } from "@/lib/booking-engine/pricing";
import { cn } from "@/lib/utils";
import { monthCells, nightPrice, roomsFor, shiftMonth, stayPrice, type CalendarRoom } from "./calendar-model";
import { n } from "./lib";

// The stay calendar (owner, 25 Dec 2026): free nights, their prices and full
// nights before the search, not after it. Tap the first night, then the day you
// leave. A native <dialog>: a sheet from the foot of a phone, a centred panel
// with two months on a computer. If the prices cannot be read the days still
// work, and the search answers as before.

type Month = Record<string, CalendarRoom>;
/** Months already read, shared by every calendar on the page for a minute or two. */
const store = new Map<string, { at: number; data: Promise<Month | null> }>();
const FRESH_MS = 90_000;

function readMonth(month: string): Promise<Month | null> {
  const kept = store.get(month);
  if (kept && Date.now() - kept.at < FRESH_MS) return kept.data;
  const data = fetch(`/api/bk/calendar?month=${month}`)
    .then(async (res) => {
      if (!res.ok) throw new Error(String(res.status));
      const { rooms } = (await res.json()) as { rooms: CalendarRoom[] };
      return Object.fromEntries(rooms.map((r) => [r.slug, r]));
    })
    .catch(() => {
      store.delete(month); // ask again next time
      return null;
    });
  store.set(month, { at: Date.now(), data });
  return data;
}

export interface StayCalendarProps {
  open: boolean;
  onClose: () => void;
  /** Which end of the stay the guest tapped. */
  pick: "in" | "out";
  checkIn: string;
  checkOut: string;
  onChange: (checkIn: string, checkOut: string) => void;
  adults: number;
  childCount: number;
  today: string;
  maxNights: number;
  maxAdvanceDays: number;
  /** Only this room's nights and prices. */
  roomSlug?: string;
}

export function StayCalendar({ open, onClose, pick, checkIn, checkOut, onChange, adults, childCount, today, maxNights, maxAdvanceDays, roomSlug }: StayCalendarProps) {
  const t = useTranslations("calendar");
  const tw = useTranslations("widget");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [first, setFirst] = useState(checkIn);
  const [last, setLast] = useState<string | null>(checkOut);
  const [step, setStep] = useState<"in" | "out">(pick);
  const [month, setMonth] = useState(checkIn.slice(0, 7));
  const [focusDate, setFocusDate] = useState(checkIn);
  const [months, setMonths] = useState<Record<string, Month | null>>({});

  const thisMonth = today.slice(0, 7);
  const lastCheckIn = addDays(today, maxAdvanceDays);
  const lastMonth = lastCheckIn.slice(0, 7);

  // Open and close the native dialog; start from the dates of the page every time.
  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      setFirst(checkIn);
      setLast(checkOut);
      setStep(pick);
      const start = pick === "out" ? checkOut : checkIn;
      setMonth(checkIn.slice(0, 7));
      setFocusDate(start);
      el.showModal();
      requestAnimationFrame(() => el.querySelector<HTMLButtonElement>(`[data-date="${start}"]`)?.focus());
      document.documentElement.style.overflow = "hidden";
    }
    if (!open && el.open) el.close();
    // The dates are read at the moment of opening only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useEffect(
    () => () => {
      document.documentElement.style.overflow = "";
    },
    []
  );

  // The two months in view, and the next one so that it is there when asked for.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    for (const m of [month, shiftMonth(month, 1), shiftMonth(month, 2)]) {
      if (m > shiftMonth(lastMonth, 1)) continue;
      void readMonth(m).then((data) => {
        if (alive) setMonths((s) => (s[m] === data ? s : { ...s, [m]: data }));
      });
    }
    return () => {
      alive = false;
    };
  }, [open, month, lastMonth]);

  const rooms = useMemo(() => {
    const merged = new Map<string, CalendarRoom>();
    for (const data of Object.values(months)) {
      for (const room of Object.values(data ?? {})) {
        const kept = merged.get(room.slug);
        merged.set(room.slug, { ...room, rates: { ...kept?.rates, ...room.rates } });
      }
    }
    return roomsFor(Array.from(merged.values()), { adults, children: childCount }, roomSlug);
  }, [months, adults, childCount, roomSlug]);

  const canStart = useCallback((d: string) => d >= today && d <= lastCheckIn && nightPrice(rooms, d) !== null, [rooms, today, lastCheckIn]);
  /** Can the stay that begins on `first` end here? */
  const canEnd = useCallback((d: string) => d > first && nightsBetween(first, d) <= maxNights && stayPrice(rooms, first, d) !== null, [rooms, first, maxNights]);

  function choose(d: string) {
    setFocusDate(d);
    if (step === "out" && canEnd(d)) {
      setLast(d);
      setStep("in");
      return;
    }
    if (!canStart(d)) return;
    setFirst(d);
    setLast(null);
    setStep("out");
  }

  function done() {
    if (last) onChange(first, last);
    onClose();
  }

  /** Arrow keys move by a day or a week, Page Up and Page Down by a month. */
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const side = locale === "ar" ? -1 : 1;
    const by = { ArrowRight: side, ArrowLeft: -side, ArrowDown: 7, ArrowUp: -7 }[e.key];
    let next: string | null = null;
    if (by !== undefined) next = addDays(focusDate, by);
    else if (e.key === "PageDown") next = `${shiftMonth(focusDate.slice(0, 7), 1)}-01`;
    else if (e.key === "PageUp") next = `${shiftMonth(focusDate.slice(0, 7), -1)}-01`;
    if (!next) return;
    e.preventDefault();
    if (next < today) next = today;
    if (next > lastCheckIn) next = lastCheckIn;
    const target = next;
    setFocusDate(target);
    const m = target.slice(0, 7);
    const twoMonths = window.matchMedia("(min-width: 768px)").matches;
    if (m < month) setMonth(m);
    else if (m > (twoMonths ? shiftMonth(month, 1) : month)) setMonth(twoMonths ? shiftMonth(m, -1) : m);
    requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLButtonElement>(`[data-date="${target}"]`)?.focus());
  }

  /** A new stay is chosen and complete. */
  const changed = !!last && (first !== checkIn || last !== checkOut);
  const nights = last ? nightsBetween(first, last) : 0;
  const price = last ? stayPrice(rooms, first, last) : undefined;
  const loaded = month in months;
  const monthName = (m: string, withYear = true) =>
    new Intl.DateTimeFormat(locale === "ar" ? "ar-OM" : "en-GB", { month: "long", ...(withYear && { year: "numeric" }), timeZone: "UTC", numberingSystem: "latn" }).format(new Date(`${m}-15T00:00:00Z`));
  const weekdays = useMemo(() => {
    const style = (weekday: "long" | "short" | "narrow") => new Intl.DateTimeFormat(locale === "ar" ? "ar-OM" : "en-GB", { weekday, timeZone: "UTC" });
    // 3 January 2027 is a Sunday. Arabic has no short form, so its days use one letter.
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(Date.UTC(2027, 0, 3 + i));
      return { short: style(locale === "ar" ? "narrow" : "short").format(d), long: style("long").format(d) };
    });
  }, [locale]);

  const unread = loaded && months[month] === null;
  const nav = "g-icon h-11 w-11 disabled:pointer-events-none disabled:bg-paper-200 disabled:text-ink-mute/60";

  function renderMonth(m: string, second: boolean) {
    return (
      <div key={m} className={cn("min-w-0", second && "hidden md:block")}>
        <h3 className="g-h4 text-center" aria-live={second ? undefined : "polite"}>
          {monthName(m)}
        </h3>
        <div className="mt-3 grid grid-cols-7 text-center text-xs text-ink-mute" aria-hidden="true">
          {weekdays.map((d) => (
            <span key={d.long} className="py-1.5">
              {d.short}
            </span>
          ))}
        </div>
        {/* Always six weeks tall, so the arrows stay under the finger from month to month. */}
        <div className="grid min-h-[20.75rem] grid-cols-7 content-start gap-y-1">
          {monthCells(m).map((d, i) => {
            if (!d) return <span key={`empty-${i}`} />;
            const rate = nightPrice(rooms, d);
            const full = rate === null;
            const inStay = !!last && d >= first && d < last;
            const start = d === first;
            const end = d === last;
            const ending = step === "out" && canEnd(d);
            const enabled = ending || canStart(d);
            const state = start ? t("isCheckIn") : end ? t("isCheckOut") : full ? t("full") : "";
            const amount = rate != null ? tc("omrAmount", { amount: formatTotal(roundTotal(rate)) }) : "";
            return (
              <button
                key={d}
                type="button"
                data-date={d}
                tabIndex={d === focusDate ? 0 : -1}
                aria-disabled={!enabled}
                aria-pressed={start || end || inStay}
                aria-label={[formatLongDate(d, locale), state, amount].filter(Boolean).join(", ")}
                onClick={() => enabled && choose(d)}
                className={cn(
                  "g-tap g-focus relative flex h-[3.25rem] flex-col items-center justify-center rounded-[18px] leading-none tabular-nums transition-colors duration-200 data-[dn]:bg-gold-200 data-[dn]:text-ink",
                  enabled ? "cursor-pointer text-ink hover:bg-paper-200" : "cursor-default text-ink-mute/60",
                  (inStay || start) && "bg-ink text-paper hover:bg-ink",
                  // One band from arrival to departure, round at both ends and at the edge of each week.
                  inStay && !start && "rounded-s-none",
                  inStay && "rounded-e-none",
                  inStay && i % 7 === 0 && "rounded-s-[18px]",
                  inStay && i % 7 === 6 && "rounded-e-[18px]",
                  end && "bg-gold-500 text-ink hover:bg-gold-500",
                  end && i % 7 !== 0 && "rounded-s-none"
                )}
              >
                <span className={cn("text-[15px] font-semibold lining-nums", !enabled && "font-normal", full && !end && !start && "line-through")}>{parseInt(d.slice(8), 10)}</span>
                {/* Its line is always there, so nothing moves when the prices arrive. */}
                <span className={cn("mt-1 h-3 text-[11px]", inStay || start ? "text-gold-200" : "text-ink-mute")}>
                  {d < today || end ? "" : full ? t("full") : rate != null ? formatTotal(roundTotal(rate)) : ""}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label={t("title")}
      onClose={() => {
        document.documentElement.style.overflow = "";
        onClose();
      }}
      // A tap on the dimmed page around the panel closes it.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="g-calendar m-0 mt-auto max-h-[94dvh] w-full max-w-none overflow-hidden rounded-t-[30px] bg-white p-0 text-ink shadow-float backdrop:bg-ink/50 md:m-auto md:w-[47rem] md:rounded-[30px]"
    >
      <div className="flex max-h-[94dvh] flex-col">
        <div className="flex items-start justify-between gap-4 px-5 pt-5 md:px-8 md:pt-7">
          <div>
            <h2 className="g-h3">{t("title")}</h2>
            <p className="g-small mt-1" aria-live="polite">
              {step === "out" ? t("pickOut") : changed ? t("pickAgain") : t("pickIn")}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("close")} className={cn(nav, "-me-1 -mt-1")}>
            <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="relative min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-4 md:px-8 md:pb-5" onKeyDown={onKeyDown}>
          <div className="pointer-events-none absolute inset-x-3 top-2 z-10 flex justify-between md:inset-x-6">
            <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} disabled={month <= thisMonth} aria-label={t("previous", { month: monthName(shiftMonth(month, -1), false) })} className={cn(nav, "pointer-events-auto")}>
              <ChevronLeft className="h-5 w-5 rtl:rotate-180" strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= lastMonth} aria-label={t("next", { month: monthName(shiftMonth(month, 1), false) })} className={cn(nav, "pointer-events-auto")}>
              <ChevronRight className="h-5 w-5 rtl:rotate-180" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
          <div className={cn("grid gap-10 transition-opacity duration-300 md:grid-cols-2", !loaded && "opacity-60")} aria-busy={!loaded}>
            {renderMonth(month, false)}
            {renderMonth(shiftMonth(month, 1), true)}
          </div>
        </div>

        <div className="border-t border-ink-line px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3.5 md:flex md:items-center md:justify-between md:gap-8 md:px-8 md:py-5">
          <div className="min-h-[3rem] md:min-w-0 md:flex-1" aria-live="polite">
            <p className="flex items-baseline justify-between gap-4 text-[15px] md:justify-start">
              <span className="font-semibold text-ink">
                {last ? t("range", { from: formatShortDate(first, locale), to: formatShortDate(last, locale) }) : t("from", { from: formatShortDate(first, locale) })}
                {last && <span className="font-normal text-ink-mute"> · {tw("nights", { count: nights, n: n(nights) })}</span>}
              </span>
              {price != null && <span className="g-price shrink-0 text-lg">{t(roomSlug ? "price" : "priceFrom", { amount: formatTotal(roundTotal(price)) })}</span>}
            </p>
            <p className="g-small mt-0.5 text-xs">{last && price === null ? t(roomSlug ? "noRoomHere" : "noRoom") : unread ? t("noPrices") : roomSlug ? t("legendRoom") : t("legend")}</p>
          </div>
          <button type="button" onClick={done} disabled={!last || price === null} className="g-btn-primary mt-3 w-full md:mt-0 md:w-auto md:shrink-0">
            {t("done")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
