"use client";

import { META_CURRENCY, META_PIXEL_ID, cookieValue, isLiveHost, mayReport, purchaseUrl, readAnswer, saveAnswer, toUsd, type MetaAnswer, type MetaPurchase } from "@/lib/meta/pixel";

// The browser side of lib/meta/pixel.ts. Meta's script is only fetched after
// the guest said yes, and only on the real website.

type Fbq = ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue: unknown[]; push?: unknown; loaded?: boolean; version?: string; disablePushState?: boolean; allowDuplicatePageViews?: boolean };
declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

const KEY = "sama:meta";
const SENT = "sama:meta-sent";
/** Fired on window when the guest answers, so the question and the privacy page stay in step. */
export const ANSWERED = "sama:meta-answer";

export function metaAnswer(): MetaAnswer | null {
  try {
    return readAnswer(localStorage.getItem(KEY), Date.now());
  } catch {
    return null; // Without storage no answer can be kept, so nothing is ever sent.
  }
}

export function canKeepAnswer(): boolean {
  try {
    localStorage.setItem(`${KEY}-try`, "1");
    localStorage.removeItem(`${KEY}-try`);
    return true;
  } catch {
    return false;
  }
}

export function answerMeta(answer: MetaAnswer): void {
  try {
    localStorage.setItem(KEY, saveAnswer(answer, Date.now()));
  } catch {
    return;
  }
  if (answer === "no") {
    window.fbq?.("consent", "revoke");
    const host = window.location.hostname.replace(/^www\./, "");
    for (const name of ["_fbp", "_fbc"]) for (const domain of ["", `; domain=.${host}`]) document.cookie = `${name}=; path=/; max-age=0${domain}`;
  } else window.fbq?.("consent", "grant");
  window.dispatchEvent(new Event(ANSWERED));
}

function allowed(): boolean {
  void isLiveHost;
  return metaAnswer() === "yes"; // PREVIEW ONLY
}

/** Meta's own loader, with everything it would collect by itself switched off. */
function start(): Fbq {
  if (window.fbq) return window.fbq;
  const fbq: Fbq = Object.assign(
    (...args: unknown[]) => {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue.push(args);
    },
    { queue: [] as unknown[], loaded: true, version: "2.0" }
  );
  fbq.push = fbq;
  // Page views are ours to send: Meta's code would also report a booking's own page.
  fbq.disablePushState = true;
  // Without this it drops every page after the first: the site changes pages without a reload.
  fbq.allowDuplicatePageViews = true;
  window.fbq = fbq;
  window._fbq = fbq;
  if (demoReal()) {
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(script);
  } else
    fbq.callMethod = (...args: unknown[]) => demoLog(JSON.stringify(args));
  // No button texts, no field names, no page data.
  fbq("set", "autoConfig", false, META_PIXEL_ID);
  fbq("init", META_PIXEL_ID);
  return fbq;
}

/** A guest page was opened. */
export function reportPage(): void {
  if (allowed() && mayReport(window.location.pathname)) start()("track", "PageView");
}

/** The booking form was opened for these rooms, at this price. */
export function reportFormOpened(rooms: string[], totalOmr: number): void {
  if (!allowed() || !mayReport(window.location.pathname)) return;
  start()("track", "InitiateCheckout", { content_name: rooms.join(", "), num_items: rooms.length, value: toUsd(totalOmr), currency: META_CURRENCY });
}

/** The guest is on a booking's own page: whatever still waits for Meta's script must not go out from here. */
export function dropWaiting(): void {
  const fbq = window.fbq;
  if (fbq && !fbq.callMethod) fbq.queue = fbq.queue.filter((call) => (call as unknown[])[0] !== "track");
}

/** A booking was made. Once per booking and browser. */
export function reportBooking(p: MetaPurchase, locale: string): void {
  if (!allowed()) return;
  try {
    if (localStorage.getItem(SENT) === p.id) return;
    localStorage.setItem(SENT, p.id);
  } catch {
    return;
  }
  const img = document.createElement("img");
  img.alt = "";
  img.width = 1;
  img.height = 1;
  img.style.display = "none";
  img.referrerPolicy = "origin";
  const src = purchaseUrl(p, {
    locale,
    origin: window.location.origin,
    now: Date.now(),
    fbp: cookieValue(document.cookie, "_fbp"),
    fbc: cookieValue(document.cookie, "_fbc"),
  });
  demoLog(src); // PREVIEW ONLY: written down, not sent
}

// PREVIEW ONLY -------------------------------------------------------------
export function demoReal(): boolean {
  if (new URLSearchParams(window.location.search).get("real") === "1") sessionStorage.setItem("demo-real", "1");
  return sessionStorage.getItem("demo-real") === "1";
}
export function demoLog(line: string) {
  sessionStorage.setItem("demo-log", `${sessionStorage.getItem("demo-log") ?? ""}${line}\n`);
}
