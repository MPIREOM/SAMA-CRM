"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { RISE_CLEAR, RISE_SCREEN, fittedSize, riseLeft, riseTravel, skyClipPath } from "@/lib/bk/headline-rise";
import { HERO_CLIP_SHADE, mayPlayHeroVideo, pickHeroVideo, type HeroVideoSources } from "@/lib/bk/hero-video";

// The silent, looping video behind the home-page headline. It sits on top of
// the hero photo, which the server renders as before: the photo is what paints
// first, and what stays when the clip cannot or should not play. The clip is
// only requested once that photo has arrived.
//
// It has no play or pause button (the owner's choice, DECISIONS 52). Where the
// phone refuses to start a clip by itself (an iPhone in Low Power Mode), it
// starts on the visitor's first tap anywhere on the page.

/** What a browser accepts as the visitor's own action. A touch that scrolls does not count: the phone refuses again and we keep waiting. */
const TAPS = ["touchend", "click", "keydown"] as const;

const headlineOf = (box: HTMLElement | null) => ({
  title: box?.querySelector<HTMLElement>("[data-rise-title]") ?? null,
  words: box?.querySelector<HTMLElement>("[data-rise-words]") ?? null,
});

/** Make the line exactly as wide as the hotel, whatever staff typed. In shares of the clip, so it holds when the screen turns. */
function fitHeadline(box: HTMLElement | null) {
  const { title, words } = headlineOf(box);
  if (!box || !title || !words || !window.matchMedia(RISE_SCREEN).matches) return;
  const line = document.createRange();
  line.selectNodeContents(words);
  const clip = title.offsetWidth;
  const size = parseFloat(getComputedStyle(words).fontSize) / clip;
  box.style.setProperty("--rise-size", fittedSize(size, line.getBoundingClientRect().width / clip).toFixed(5));
}

/** The headline waits for the clip (`.g-rise-words`); this shows it, right above the roof, where there is nothing to wait for. */
function showHeadline(box: HTMLElement | null) {
  const { words } = headlineOf(box);
  if (!box || !words || box.dataset.headline === "risen") return;
  // Already readable: leave it, a second fade would blink.
  box.dataset.headline = Number(getComputedStyle(words).opacity) > 0.9 ? "shown" : "show";
}

/** Tells the offer popup to hold back while the words are on their way (offer-popup.tsx, busy). */
const RISING = "data-rising";
/** As long as the page itself waits for the clip (.g-rise-words): then the headline shows, and nothing holds back any more. */
const LATE_MS = 4500;

/** The opening logo still covers the page; from the moment it fades, the clip may run. */
const underSplash = () => document.documentElement.classList.contains("splash-open") && !document.querySelector("#g-splash[data-leaving]");

/** Give up waiting for a clip that stands still, so the words are never left half hidden. */
const STALLED_MS = 4000;

/**
 * Bring the headline up from behind the building, in step with the clip's own
 * clock, so words and drone climb together and pause together. Once: after
 * that the words rest in the sky, also when the clip starts over.
 */
function riseHeadline(video: HTMLVideoElement, box: HTMLElement | null): () => void {
  const { title, words } = headlineOf(box);
  if (!box || !title || !words || !window.matchMedia(RISE_SCREEN).matches) {
    showHeadline(box);
    return () => {};
  }
  const dir = getComputedStyle(words).direction === "rtl" ? "rtl" : "ltr";
  // Words that were already showing (a clip started by a tap) fade first.
  const shown = Number(getComputedStyle(words).opacity);
  box.dataset.headline = "shown";
  let frame = 0;
  let clock = -1;
  let movedAt = performance.now();
  const rest = () => {
    cancelAnimationFrame(frame);
    box.dataset.headline = "risen";
    words.style.transform = "";
    words.style.opacity = "";
    words.style.willChange = "";
    title.style.clipPath = "";
    box.removeAttribute(RISING);
  };
  const step = (now: number) => {
    const seconds = video.currentTime;
    if (seconds !== clock) movedAt = now;
    // Started over, or stuck while it should be playing.
    if (seconds < clock - 0.5 || (!video.paused && now - movedAt > STALLED_MS)) return rest();
    clock = seconds;
    const left = riseLeft(seconds);
    if (left === 0) return rest();
    box.toggleAttribute(RISING, !video.paused && seconds < RISE_CLEAR);
    if (left === 1) {
      words.style.opacity = String(Math.max(0, shown - seconds / 0.5));
    } else {
      box.dataset.headline = "risen";
      const travel = riseTravel(title.offsetHeight, words.offsetTop, parseFloat(getComputedStyle(words).fontSize), dir);
      title.style.clipPath = seconds < RISE_CLEAR ? skyClipPath(seconds) : "";
      words.style.opacity = "1";
      words.style.transform = `translate3d(0, ${(travel * left).toFixed(2)}px, 0)`;
    }
    frame = requestAnimationFrame(step);
  };
  words.style.willChange = "transform";
  step(performance.now());
  return rest;
}

type NetworkInformation = { saveData?: boolean; effectiveType?: string };

export function HeroVideo({
  wide,
  phone,
  still = "",
}: HeroVideoSources & {
  /** The phone clip's own first picture, when the page shows it in place of the photo; "" otherwise. */
  still?: string;
}) {
  const [src, setSrc] = useState("");
  const [showing, setShowing] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const boxRef = useRef<HTMLElement | null>(null);

  // Choose the clip once the photo is in, and again when the screen is turned.
  useEffect(() => {
    const upright = window.matchMedia("(max-aspect-ratio: 1/1)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection;
    const choose = () => {
      const allowed = mayPlayHeroVideo({
        reducedMotion: reduced.matches,
        saveData: connection?.saveData,
        effectiveType: connection?.effectiveType,
      });
      const clip = allowed ? pickHeroVideo({ wide, phone }, upright.matches) : "";
      setSrc(clip);
      fitHeadline(boxRef.current);
      if (!clip) showHeadline(boxRef.current);
    };
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      choose();
      upright.addEventListener("change", choose);
      reduced.addEventListener("change", choose);
    };
    boxRef.current = document.querySelector<HTMLElement>("[data-hero-box]");
    fitHeadline(boxRef.current);
    // Again in the display face, should it arrive after the first paint.
    document.fonts?.ready.then(() => fitHeadline(boxRef.current));
    const photo = boxRef.current?.querySelector("img");
    if (document.readyState === "complete" || photo?.complete) start();
    else {
      photo?.addEventListener("load", start, { once: true });
      window.addEventListener("load", start, { once: true });
    }
    return () => {
      photo?.removeEventListener("load", start);
      window.removeEventListener("load", start);
      upright.removeEventListener("change", choose);
      reduced.removeEventListener("change", choose);
    };
  }, [wide, phone]);

  // Play while the hero is on screen, rest when it has been scrolled past.
  useEffect(() => {
    setShowing(false);
    const video = videoRef.current;
    if (!src || !video) return;
    // React sets `muted` as a property only after insertion; browsers refuse
    // to start a clip on its own unless it is silent, so set it first.
    video.muted = true;
    let onScreen = true;
    let closed = false;
    let settle = () => {};
    const box = boxRef.current;
    let late = 0;
    const holdPopup = () => {
      if (!box?.querySelector("[data-rise-words]") || box.dataset.headline || !window.matchMedia(RISE_SCREEN).matches) return;
      box.setAttribute(RISING, "");
      late = window.setTimeout(() => box.removeAttribute(RISING), LATE_MS);
    };
    const onFirstPlaying = () => {
      window.clearTimeout(late);
      settle = riseHeadline(video, box);
    };
    video.addEventListener("playing", onFirstPlaying, { once: true });
    const attempt = () => {
      video.play().catch((err: unknown) => {
        // Refused: the photo stays until the visitor's first tap. Any other
        // failure (the clip was paused while starting) is settled by the next try.
        if (err instanceof DOMException && err.name === "NotAllowedError" && !closed) {
          waitForTap();
          window.clearTimeout(late);
          box?.removeAttribute(RISING);
          showHeadline(box);
        }
      });
    };
    const play = () => {
      if (onScreen && !document.hidden && !underSplash()) attempt();
    };
    // First visit: start as the opening logo leaves, not behind it.
    const splash = new MutationObserver(() => {
      if (underSplash()) return;
      splash.disconnect();
      holdPopup();
      play();
    });
    if (underSplash()) {
      const logo = document.getElementById("g-splash");
      if (logo) splash.observe(logo, { attributes: true });
      splash.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    } else holdPopup();
    const onTap = () => {
      stopWaiting();
      // Asked for inside the tap itself, which is what lifts the refusal. Below
      // the hero it only lifts it: the clip starts when the hero is back in view.
      attempt();
      if (!onScreen) video.pause();
    };
    const waitForTap = () => TAPS.forEach((type) => document.addEventListener(type, onTap, { passive: true, capture: true }));
    const stopWaiting = () => TAPS.forEach((type) => document.removeEventListener(type, onTap, { capture: true }));
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = Boolean(entry?.isIntersecting);
      if (onScreen) play();
      else video.pause();
    });
    observer.observe(video);
    // Try again once there is something to show, and when the visitor comes
    // back: phones stop a clip when they switch apps and do not restart it.
    video.addEventListener("canplay", play);
    document.addEventListener("visibilitychange", play);
    return () => {
      closed = true;
      settle();
      splash.disconnect();
      window.clearTimeout(late);
      box?.removeAttribute(RISING);
      video.removeEventListener("playing", onFirstPlaying);
      stopWaiting();
      observer.disconnect();
      video.removeEventListener("canplay", play);
      document.removeEventListener("visibilitychange", play);
    };
  }, [src]);

  if (!src) return null;
  return (
    <div className={cn("absolute inset-0 transition-opacity duration-1000", showing ? "opacity-100" : "opacity-0")}>
      <video
        key={src}
        ref={videoRef}
        src={src}
        muted
        loop
        playsInline
        disablePictureInPicture
        preload="auto"
        tabIndex={-1}
        aria-hidden="true"
        className="h-full w-full object-cover [&::-webkit-media-controls-start-playback-button]:!hidden"
        onPlaying={() => setShowing(true)}
        onError={() => {
          setSrc("");
          showHeadline(boxRef.current);
        }}
      />
      {/* A clip changes under the words, so the lower part, where they sit, is shaded a little more.
          Over its own still the page has that shade already: twice would darken the picture as the clip starts. */}
      {!(still && src === phone) && <div className={HERO_CLIP_SHADE} aria-hidden="true" />}
    </div>
  );
}
