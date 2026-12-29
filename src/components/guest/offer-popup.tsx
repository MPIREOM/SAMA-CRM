"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, X } from "lucide-react";
import { Link, usePathname, type Locale } from "@/i18n/routing";
import { muscatToday } from "@/lib/booking-engine/dates";
import { currentOffers, firstStay, type Offer } from "@/lib/booking-engine/offers";
import { cn } from "@/lib/utils";
import { hasBookingDraft } from "./booking-draft";
import { offerWords } from "./offer-text";
import { searchParamsFor } from "./schemas";

// The offer popup (owner, 29 Dec 2026: "a popup page shows up the offer").
// A sheet at the foot of a phone, a card in the middle of a computer. It waits
// until the guest has had a look at the page, and it never comes up while they
// are booking: not on the booking pages, not over the booking box or another
// window, not once they have started to fill in the form. The ✕, the dark
// ground, Escape and the phone's own focus all close it.

const WAIT_MS = 4000;
const LEAVE_MS = 300;
const WEEK_MS = 7 * 86_400_000;
/** Pages where a guest books or looks at a booking, and the page that lists the offers anyway. */
const QUIET = /^\/(book|booking|whats-on)(\/|$)/;
const FOCUSABLE = "button:not([disabled]), [href]";

const keyOf = (id: string) => `sama:offer:${id}`;

/** How often is staff's choice, offer by offer. Without storage it counts as seen: better never than on every page. */
function seen(o: Offer): boolean {
  try {
    if (o.popup_repeat === "visit") return sessionStorage.getItem(keyOf(o.id)) !== null;
    const at = Number(localStorage.getItem(keyOf(o.id)));
    return at > 0 && (o.popup_repeat === "once" || Date.now() - at < WEEK_MS);
  } catch {
    return true;
  }
}

function markSeen(o: Offer) {
  try {
    (o.popup_repeat === "visit" ? sessionStorage : localStorage).setItem(keyOf(o.id), String(Date.now()));
  } catch {
    // Nothing to remember it in.
  }
}

/** The guest is in the middle of something: a date, a field, a photo, the opening logo. */
function busy(): boolean {
  const at = document.activeElement;
  return (
    document.hidden ||
    document.documentElement.classList.contains("splash-open") ||
    document.querySelector('[role="dialog"]') !== null ||
    !!at?.matches("input, textarea, select") ||
    !!at?.closest("#availability") ||
    hasBookingDraft()
  );
}

export function OfferPopup({ offers }: { offers: Offer[] }) {
  const t = useTranslations("offers");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [leaving, setLeaving] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Another page closes it, and starts the wait again.
  useEffect(() => {
    setOffer(null);
    setLeaving(false);
    if (QUIET.test(pathname)) return;
    const timer = window.setInterval(() => {
      // Asked again each time: the page may have been open since before the offer's last day.
      const next = currentOffers(offers, muscatToday()).find((o) => o.popup && !seen(o));
      if (!next) return window.clearInterval(timer);
      if (busy()) return;
      window.clearInterval(timer);
      markSeen(next);
      setOffer(next);
    }, WAIT_MS);
    return () => window.clearInterval(timer);
  }, [pathname, offers]);

  const close = useCallback(() => {
    setLeaving(true);
    window.setTimeout(() => {
      setOffer(null);
      setLeaving(false);
    }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : LEAVE_MS);
  }, []);

  useEffect(() => {
    if (!offer) return;
    const opener = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
      if (e.key !== "Tab" || !boxRef.current) return;
      const items = Array.from(boxRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      const [first, last] = [items[0], items[items.length - 1]];
      const at = document.activeElement;
      if (e.shiftKey ? at === first : at === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, [offer, close]);

  if (!offer) return null;
  const words = offerWords(offer, locale, t, tc);

  return createPortal(
    <div className={cn("g-fade fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6", leaving && "g-leaving")}>
      <div className="absolute inset-0 bg-ink/55" onClick={close} aria-hidden="true" />
      <div
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="offer-popup-title"
        data-testid="offer-popup"
        className="g-enter relative max-h-[85dvh] w-full overflow-y-auto rounded-t-[30px] bg-paper p-6 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:max-w-md sm:rounded-[30px] sm:p-9"
      >
        <div className="flex items-start justify-between gap-4">
          <p className="g-eyebrow-gold pt-3">{t("eyebrow")}</p>
          <button ref={closeRef} type="button" onClick={close} aria-label={t("close")} className="g-icon g-icon-quiet -me-2 -mt-1 shrink-0">
            <X className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>
        <h2 id="offer-popup-title" className="g-h3 mt-3">
          {words.title}
        </h2>
        <p className="g-price mt-4 text-2xl">{words.price}</p>
        <p className="g-small mt-1">{t("inAll")}</p>
        {words.text && <p className="g-body mt-4 whitespace-pre-line">{words.text}</p>}
        <p className="g-small mt-4">
          {words.stay}
          <br />
          {words.until}
        </p>
        <Link
          href={{ pathname: "/book", query: searchParamsFor({ ...firstStay(offer, muscatToday()), adults: 2, children: 0 }) }}
          className="g-btn-gold mt-7 w-full"
        >
          {t("rooms")}
          <ArrowRight className="g-btn-arrow" strokeWidth={1.7} aria-hidden="true" />
        </Link>
        <p className="mt-5 text-center">
          <Link href={{ pathname: "/whats-on", hash: "offers" }} className="g-link">
            {t("details")}
          </Link>
        </p>
      </div>
    </div>,
    document.body
  );
}
