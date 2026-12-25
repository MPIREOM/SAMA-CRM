"use client";

import { useEffect, useId, useState, useTransition, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight } from "lucide-react";
import { useRouter, type Locale } from "@/i18n/routing";
import { addDays, nightsBetween } from "@/lib/booking-engine/pricing";
import { formatShortDate, muscatToday } from "@/lib/booking-engine/dates";
import { cn } from "@/lib/utils";
import { DateCell } from "./date-cell";
import { StayCalendar } from "./stay-calendar";
import { GuestCount, type GuestLimit } from "./guest-count";
import { searchParamsFor, type SearchQuery } from "./schemas";
import { n } from "./lib";

// The booking bar: four fields on one line (stacked on phones) and one
// button. On the home page it floats over the foot of the hero ("hero");
// elsewhere it sits inside the page ("panel"); in a narrow sidebar the
// fields stack two by two with a full-width button ("stack").

export interface AvailabilityWidgetProps {
  /** Muscat "today" computed on the server so SSR and hydration agree. */
  today: string;
  maxNights: number;
  maxAdvanceDays: number;
  /** One booking may hold more rooms (Settings): the guest limit then says so. */
  severalRooms: boolean;
  checkInTime: string;
  checkOutTime: string;
  initial?: Partial<SearchQuery>;
  /** When set, the search goes straight to /book/[slug]. */
  roomSlug?: string;
  roomName?: string;
  variant?: "hero" | "panel" | "stack";
  id?: string;
  onSubmitted?: () => void;
  autoFocus?: boolean;
}

export function AvailabilityWidget({
  today: serverToday,
  maxNights,
  maxAdvanceDays,
  severalRooms,
  checkInTime,
  checkOutTime,
  initial,
  roomSlug,
  roomName,
  variant = "hero",
  id = "availability",
  onSubmitted,
  autoFocus,
}: AvailabilityWidgetProps) {
  const t = useTranslations("widget");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const uid = useId();
  const [pending, startTransition] = useTransition();

  // The server value keeps SSR and hydration identical; pages may be cached
  // (ISR), so after mount we re-derive "today" in hotel time on the client.
  const [today, setToday] = useState(serverToday);
  const [checkIn, setCheckIn] = useState(initial?.checkin && initial.checkin >= serverToday ? initial.checkin : serverToday);
  const [checkOut, setCheckOut] = useState(() => {
    const ci = initial?.checkin && initial.checkin >= serverToday ? initial.checkin : serverToday;
    return initial?.checkout && initial.checkout > ci ? initial.checkout : addDays(ci, 1);
  });
  useEffect(() => {
    const now = muscatToday();
    if (now === serverToday) return;
    setToday(now);
    if (checkIn < now) {
      setCheckIn(now);
      if (checkOut <= now) setCheckOut(addDays(now, 1));
    }
  }, [serverToday, checkIn, checkOut]);
  const [adults, setAdults] = useState(initial?.adults ?? 2);
  const [children, setChildren] = useState(initial?.children ?? 0);
  /** Which date the calendar is open for. */
  const [picking, setPicking] = useState<"in" | "out" | null>(null);
  /** The guest reached the most or the fewest a room takes: the foot of the box says so. */
  const [limit, setLimit] = useState<GuestLimit | null>(null);

  const nights = nightsBetween(checkIn, checkOut);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const query = searchParamsFor({ checkin: checkIn, checkout: checkOut, adults, children });
    startTransition(() => {
      router.push({ pathname: roomSlug ? `/book/${roomSlug}` : "/book", query });
      onSubmitted?.();
    });
  }

  const hero = variant === "hero";
  const stack = variant === "stack";

  return (
    <>
      <form
        id={id}
        onSubmit={submit}
        aria-labelledby={`${uid}-title`}
        className={cn("overflow-hidden bg-white text-ink", hero ? "rounded-[30px] shadow-float" : "g-card")}
      >
        <h2 id={`${uid}-title`} className="sr-only">
          {roomName ? t("forRoom", { name: roomName }) : t("title")}
        </h2>

        <div
          className={cn(
            "grid grid-cols-2 divide-ink-line",
            !stack && "lg:grid-cols-[1fr_1fr_auto_auto_auto] lg:divide-x rtl:lg:divide-x-reverse"
          )}
        >
          <DateCell
            label={t("checkIn")}
            text={formatShortDate(checkIn, locale)}
            open={picking === "in"}
            onOpen={() => setPicking("in")}
            autoFocus={autoFocus}
            className={cn("border-b", !stack && "lg:border-b-0")}
          />
          <DateCell
            label={t("checkOut")}
            text={formatShortDate(checkOut, locale)}
            open={picking === "out"}
            onOpen={() => setPicking("out")}
            className={cn("border-b border-s", !stack && "lg:border-b-0 lg:border-s-0")}
          />
          <GuestCount kind="adults" value={adults} onChange={(v) => (setAdults(v), setLimit(null))} onLimit={setLimit} column={!stack} className={cn(!stack && "sm:col-span-1")} />
          <GuestCount kind="children" value={children} onChange={(v) => (setChildren(v), setLimit(null))} onLimit={setLimit} column={!stack} className={cn("border-t border-ink-line", !stack && "sm:col-span-1 sm:border-s sm:border-t-0 lg:border-s-0")} />
          <div className={cn("col-span-2 flex items-center border-t border-ink-line p-2.5", !stack && "lg:col-span-1 lg:border-t-0")}>
            <button type="submit" aria-busy={pending || undefined} className={cn("g-btn-primary w-full", !stack && "lg:min-w-[13rem]")}>
              <span aria-live="polite">{pending ? t("searching") : t("search")}</span>
              <ArrowRight className="g-btn-arrow" strokeWidth={1.7} aria-hidden="true" />
            </button>
          </div>
        </div>

        <p className="flex min-h-11 items-center justify-between gap-4 border-t border-ink-line px-5 py-1.5 text-sm text-ink-mute sm:px-6">
          <span role="status" className={cn(limit && "font-semibold text-gold-800")}>
            {limit ? t(limit === "max" ? (severalRooms ? "limitMaxRooms" : "limitMax") : "limitMin") : nights >= maxNights ? t("maxNights", { n: n(maxNights) }) : t("dateHint", { time: checkInTime, time2: checkOutTime })}
          </span>
          <span className="shrink-0 tabular-nums" aria-live="polite">
            {t("nights", { count: nights, n: n(nights) })}
          </span>
        </p>
      </form>
      {/* Outside the form: its buttons search nothing. */}
      <StayCalendar
        open={picking !== null}
        onClose={() => setPicking(null)}
        pick={picking ?? "in"}
        checkIn={checkIn}
        checkOut={checkOut}
        onChange={(from, to) => {
          setCheckIn(from);
          setCheckOut(to);
        }}
        adults={adults}
        childCount={children}
        today={today}
        maxNights={maxNights}
        maxAdvanceDays={maxAdvanceDays}
        roomSlug={roomSlug}
      />
    </>
  );
}
