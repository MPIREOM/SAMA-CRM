"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import { mayAsk, mayReport, type MetaAnswer } from "@/lib/meta/pixel";
import { trackEvent } from "./analytics-tracker";
import { ANSWERED, answerMeta, canKeepAnswer, dropWaiting, metaAnswer, reportPage } from "./meta-tracking";

// Asks the guest whether Meta (Facebook and Instagram) may learn of the visit,
// and reports the pages of those who allow it. Oman's data protection law wants
// a clear yes before personal data is used or leaves the country, so nothing is
// sent before "Allow", both answers weigh the same, and an unanswered question
// means no. The card speaks of cookies and an advertising partner (the owner's
// wish); its link opens the part of the privacy page that names Meta, so keep
// that name there. It lets the headline, an offer popup and a guest who is typing go first.

/** Quiet seconds in a row before the question: longer than an offer popup waits (offer-popup.tsx), so the offer always goes first. */
const WAIT_S = 5;
const WAIT_BOOKING_S = 3;
const LEAVE_MS = 300;

function busy(): boolean {
  return (
    document.hidden ||
    document.documentElement.classList.contains("splash-open") ||
    document.querySelector('[role="dialog"], dialog[open], .g-page[aria-busy="true"], [data-rising]') !== null ||
    !!document.activeElement?.matches("input, textarea, select")
  );
}

export function MetaConsent() {
  const t = useTranslations("metaAds");
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // Every page opened, once the guest has allowed it.
  useEffect(() => {
    if (mayReport(pathname)) reportPage();
    else dropWaiting();
  }, [pathname]);

  const ask = mayAsk(pathname);
  const atBooking = /^\/(en|ar)\/book$/.test(pathname);
  useEffect(() => {
    if (!ask || open || metaAnswer() || !canKeepAnswer()) return;
    let quiet = 0;
    const timer = window.setInterval(() => {
      quiet = busy() ? 0 : quiet + 1;
      if (quiet < (atBooking ? WAIT_BOOKING_S : WAIT_S)) return;
      window.clearInterval(timer);
      setOpen(true);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [ask, atBooking, open]);

  // Answered here, on the privacy page or in another tab.
  useEffect(() => {
    const close = () => metaAnswer() && setOpen(false);
    window.addEventListener(ANSWERED, close);
    window.addEventListener("storage", close);
    return () => {
      window.removeEventListener(ANSWERED, close);
      window.removeEventListener("storage", close);
    };
  }, []);

  // The WhatsApp button makes way (data-keep-clear); it looks again when the window changes.
  const shown = open && ask;
  useEffect(() => {
    window.dispatchEvent(new Event("resize"));
  }, [shown]);

  function answer(a: MetaAnswer) {
    setLeaving(true);
    trackEvent(a === "yes" ? "meta_yes" : "meta_no");
    window.setTimeout(() => {
      setLeaving(false);
      setOpen(false);
      answerMeta(a);
      if (a === "yes") reportPage();
    }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : LEAVE_MS);
  }

  if (!shown) return null;
  return (
    <section aria-labelledby="meta-ask-title" data-keep-clear data-testid="meta-ask" className={leaving ? "g-ask g-leaving" : "g-ask"}>
      <h2 id="meta-ask-title" className="text-base font-semibold leading-snug text-ink">
        {t("title")}
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
        {t("body")}{" "}
        <Link href="/privacy#ads" className="g-inline">
          {t("more")}
        </Link>
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <button type="button" onClick={() => answer("no")} disabled={leaving} className="g-btn-outline g-btn-sm w-full">
          {t("no")}
        </button>
        <button type="button" onClick={() => answer("yes")} disabled={leaving} className="g-btn-outline g-btn-sm w-full">
          {t("yes")}
        </button>
      </div>
    </section>
  );
}

/** The same choice on the privacy page, where a guest can change it at any time. */
export function MetaChoice() {
  const t = useTranslations("metaAds");
  const [now, setNow] = useState<MetaAnswer | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setNow(metaAnswer());
    setReady(canKeepAnswer());
  }, []);
  function choose(a: MetaAnswer) {
    trackEvent(a === "yes" ? "meta_yes" : "meta_no");
    answerMeta(a);
    setNow(a);
    if (a === "yes") reportPage();
  }
  return (
    <div className="g-card mt-2 p-5" data-testid="meta-choice">
      <p role="status" className="font-semibold text-ink">
        {t(now === "yes" ? "nowYes" : "nowNo")}
      </p>
      <button type="button" disabled={!ready} onClick={() => choose(now === "yes" ? "no" : "yes")} className="g-btn-outline g-btn-sm mt-4">
        {t(now === "yes" ? "turnOff" : "turnOn")}
      </button>
    </div>
  );
}
