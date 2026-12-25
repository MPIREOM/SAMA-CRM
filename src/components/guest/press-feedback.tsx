"use client";

import { useEffect } from "react";

// The answer to a tap: colour spreads from where the finger lands, the moment
// it lands (globals.css, "Buttons: Round"). One listener for the whole guest
// site, so server-rendered links answer too. The mark stays at least 130 ms,
// long enough to be seen on a quick tap, and goes at once when the finger
// turns out to be scrolling (pointercancel).

const PRESSABLE =
  ".g-btn, .g-btn-primary, .g-btn-gold, .g-btn-outline, .g-btn-light, .g-btn-ghost, .g-btn-danger, .g-link, .g-icon, .g-whatsapp, .g-choice, .g-toggle, .g-stepper > button, .g-line, .g-tap";
const MIN_MS = 130;

export function PressFeedback() {
  useEffect(() => {
    let held: { el: HTMLElement; at: number } | null = null;

    function down(e: PointerEvent) {
      if (e.button !== 0 || !(e.target instanceof Element)) return;
      const el = e.target.closest<HTMLElement>(PRESSABLE);
      if (!el || el.matches(':disabled, [aria-disabled="true"], [aria-busy="true"]')) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--g-x", `${e.clientX - r.left}px`);
      el.style.setProperty("--g-y", `${e.clientY - r.top}px`);
      el.setAttribute("data-dn", "");
      held = { el, at: performance.now() };
    }
    function up() {
      if (!held) return;
      const { el, at } = held;
      held = null;
      window.setTimeout(() => el.removeAttribute("data-dn"), Math.max(0, MIN_MS - (performance.now() - at)));
    }

    document.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", up);
    return () => {
      document.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", up);
    };
  }, []);
  return null;
}
