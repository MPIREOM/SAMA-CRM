"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";

// How one page becomes the next.
//
// After Select a gold circle grows out of the pressed button and
// clears on the next page. The circle waits for that page: the button calls
// armOpening(), and the next page carries an <OpeningGate/>, which React only
// renders once the page has arrived. The gate then holds the page back for the
// 380 ms the circle needs (it suspends, and the router keeps the old page on
// screen meanwhile) and clears the circle once the new page is in place.
// Every other change of page is a plain fade (PageFade).
//
// Confirm does not use it: there the server sends the guest on (a redirect), and
// the page a guest sees right after booking is no place for a trick that only a
// real booking can prove.
//
// If anything goes wrong on the way the circle takes itself away: it never
// covers a page for more than HOLD_MS after it has grown.

const GROW_MS = 380;
const CLEAR_MS = 280;
const HOLD_MS = 2500;
/** A press this old no longer opens anything (the guest went elsewhere). */
const STALE_MS = 60_000;

let armed: { el: HTMLElement; at: number } | null = null;
let growing: Promise<void> | null = null;
let circle: HTMLElement | null = null;
let opened = 0;

/** Before the new page is painted; on the server there is nothing to do. */
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function armOpening(el: HTMLElement | null) {
  armed = el ? { el, at: Date.now() } : null;
}

export function disarmOpening() {
  armed = null;
}

function grow(el: HTMLElement): Promise<void> {
  const b = el.getBoundingClientRect();
  const x = b.left + b.width / 2;
  const y = b.top + b.height / 2;
  // Far enough to pass the furthest corner of the screen.
  const reach = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const dot = document.createElement("div");
  dot.setAttribute("aria-hidden", "true");
  dot.style.cssText = `position:fixed;left:${x - 31}px;top:${y - 31}px;width:62px;height:62px;border-radius:50%;background:var(--brand-gold);z-index:90;pointer-events:none`;
  document.body.appendChild(dot);
  circle = dot;
  dot.animate([{ transform: "scale(1)" }, { transform: `scale(${(reach / 31) * 1.05})` }], { duration: GROW_MS, easing: "cubic-bezier(.5,0,.3,1)", fill: "forwards" });
  // Timers, not the animation's own promise: a paused tab must not hold the page.
  window.setTimeout(clear, GROW_MS + HOLD_MS);
  return new Promise((done) => window.setTimeout(done, GROW_MS));
}

function clear() {
  const dot = circle;
  if (!dot) return;
  circle = null;
  dot.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CLEAR_MS, easing: "ease", fill: "forwards" });
  window.setTimeout(() => dot.remove(), CLEAR_MS);
}

/** Put on a page that opens out of a button. Renders nothing. */
export function OpeningGate() {
  if (typeof window !== "undefined") {
    if (growing) throw growing;
    if (armed) {
      const { el, at } = armed;
      armed = null;
      if (el.isConnected && Date.now() - at < STALE_MS && !calm() && typeof el.animate === "function") {
        growing = grow(el).then(() => {
          growing = null;
        });
        throw growing;
      }
    }
  }
  return <Clear />;
}

function Clear() {
  useBeforePaint(() => {
    if (circle) opened = Date.now();
    clear();
  }, []);
  return null;
}

/** Every other new page fades in. Same page, other dates: no fade. */
export function PageFade() {
  const pathname = usePathname();
  const last = useRef(pathname);
  useBeforePaint(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    if (circle || Date.now() - opened < 1000 || calm()) return;
    document.getElementById("main")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease" });
  }, [pathname]);
  return null;
}
