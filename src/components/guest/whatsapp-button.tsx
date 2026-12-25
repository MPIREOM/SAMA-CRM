"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { Locale } from "@/i18n/routing";
import { formatLongDate } from "@/lib/booking-engine/dates";
import { n, waLink } from "./lib";
import { searchQuerySchema } from "./schemas";

// The round WhatsApp button at the bottom right of every guest page, in both
// languages (owner, 25 Dec 2026). It opens a chat with the hotel's number,
// where the assistant answers, with a first line that already names the room
// and the dates the guest is looking at.
//
// It never sits on something a guest has to press: it rides above the bar
// pinned to the foot of a phone screen (body[data-bottom-bar], globals.css)
// and makes way for the booking box and for [data-keep-clear], and it steps
// aside on phones while a guest is typing.

const KEEP_CLEAR = "#availability, [data-keep-clear]";
/** Rides up over a box that only peeks in at the foot of the screen; steps aside for a taller one. */
const MAX_LIFT = 190;
/** A room's prices and its Select stand one above the other: enough to rise over all three. */
const MAX_LIFT_PRICES = 290;
const GAP = 12;
const PHONE = "(max-width: 767.98px)";
const TYPING = "input:not([type=checkbox]):not([type=radio]), textarea";

export function WhatsAppButton({ phone, rooms }: { phone: string; rooms: Record<string, string> }) {
  const t = useTranslations("chat");
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const params = useSearchParams();
  const ref = useRef<HTMLAnchorElement>(null);

  const slug = pathname.match(/^\/(?:en|ar)\/(?:rooms|book)\/([^/]+)/)?.[1];
  const room = slug ? rooms[slug] : undefined;
  const parsed = searchQuerySchema.safeParse(Object.fromEntries(params.entries()));
  const about = [
    room,
    parsed.success ? t("dates", { from: formatLongDate(parsed.data.checkin, locale), to: formatLongDate(parsed.data.checkout, locale) }) : null,
    parsed.success ? t("guests", { adults: parsed.data.adults, a: n(parsed.data.adults), children: parsed.data.children, c: n(parsed.data.children) }) : null,
  ].filter(Boolean);
  const text = about.length > 0 ? t("helloAbout", { about: about.join(locale === "ar" ? "، " : ", ") }) : t("hello");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      const size = el.offsetHeight;
      const bottom = window.innerHeight - parseFloat(getComputedStyle(el).bottom);
      const right = el.offsetLeft + el.offsetWidth;
      let lift = 0;
      let aside = window.matchMedia(PHONE).matches && !!document.activeElement?.matches(TYPING);
      const boxes = Array.from(document.querySelectorAll(KEEP_CLEAR), (box) => {
        const { top, bottom: end, left, right: edge, width } = box.getBoundingClientRect();
        return { top, bottom: end, left, right: edge, width, max: box.id === "availability" ? MAX_LIFT : MAX_LIFT_PRICES };
      }).filter(
        (r) => r.width > 0 && r.right > el.offsetLeft && r.left < right,
      );
      // Clearing one box can land the button on the next one up, so look again from there.
      for (let pass = 0; pass <= boxes.length && !aside; pass += 1) {
        const foot = bottom - lift;
        const hit = boxes.filter((r) => r.top < foot && r.bottom > foot - size);
        if (hit.length === 0) break;
        lift = Math.max(...hit.map((r) => bottom - r.top + GAP));
        aside = lift > Math.min(...hit.map((r) => r.max));
      }
      if (!aside) el.style.setProperty("--g-lift", `${-lift}px`);
      el.toggleAttribute("data-aside", aside);
      el.tabIndex = aside ? -1 : 0;
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    place();
    // The page under a new address may still be arriving.
    const late = window.setTimeout(queue, 400);
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    document.addEventListener("focusin", queue);
    document.addEventListener("focusout", queue);
    // Boxes rise into place as they appear.
    document.addEventListener("transitionend", queue);
    // The pinned bar comes and goes, and the page grows as photos and folds open.
    const bar = new MutationObserver(queue);
    bar.observe(document.body, { attributes: true, attributeFilter: ["data-bottom-bar"] });
    const page = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(queue);
    page?.observe(document.body);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(late);
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      document.removeEventListener("focusin", queue);
      document.removeEventListener("focusout", queue);
      document.removeEventListener("transitionend", queue);
      bar.disconnect();
      page?.disconnect();
    };
  }, [pathname, params]);

  return (
    <a ref={ref} href={waLink(phone, text)} target="_blank" rel="noopener noreferrer" aria-label={t("label")} className="g-whatsapp">
      {/* The brand's own mark (simple-icons, CC0), in the hotel's gold on ink. */}
      <span className="g-whatsapp-mark" aria-hidden="true" />
    </a>
  );
}
