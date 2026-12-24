"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { mayPlayHeroVideo, pickHeroVideo, type HeroVideoSources } from "@/lib/bk/hero-video";

// The silent, looping video behind the home-page headline. It sits on top of
// the hero photo, which the server renders as before: the photo is what paints
// first, and what stays when the clip cannot or should not play. The clip is
// only requested once the page itself has finished loading.
//
// It has no play or pause button (the owner's choice, DECISIONS 52). Where the
// phone refuses to start a clip by itself (an iPhone in Low Power Mode), it
// starts on the visitor's first tap anywhere on the page.

/** What a browser accepts as the visitor's own action. A touch that scrolls does not count: the phone refuses again and we keep waiting. */
const TAPS = ["touchend", "click", "keydown"] as const;

type NetworkInformation = { saveData?: boolean; effectiveType?: string };

export function HeroVideo({ wide, phone }: HeroVideoSources) {
  const [src, setSrc] = useState("");
  const [showing, setShowing] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Choose the clip after the page has loaded, and again when the screen is turned.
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
      setSrc(allowed ? pickHeroVideo({ wide, phone }, upright.matches) : "");
    };
    const start = () => {
      choose();
      upright.addEventListener("change", choose);
      reduced.addEventListener("change", choose);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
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
    // PREVIEW ONLY, NEVER MERGE: refuse to start until asked inside a tap, as an iPhone in Low Power Mode does.
    let lifted = false;
    video.play = function () {
      lifted ||= Boolean((navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive);
      return lifted ? HTMLMediaElement.prototype.play.call(this) : Promise.reject(new DOMException("refused", "NotAllowedError"));
    };
    let onScreen = true;
    let closed = false;
    const attempt = () => {
      video.play().catch((err: unknown) => {
        // Refused: the photo stays until the visitor's first tap. Any other
        // failure (the clip was paused while starting) is settled by the next try.
        if (err instanceof DOMException && err.name === "NotAllowedError" && !closed) waitForTap();
      });
    };
    const play = () => {
      if (onScreen && !document.hidden) attempt();
    };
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
        onError={() => setSrc("")}
      />
      {/* A clip changes under the words, so the lower part, where they sit, is shaded a little more. */}
      <div className="absolute inset-0 bg-gradient-to-t from-ink/35 from-0% via-ink/35 via-40% to-transparent to-60%" aria-hidden="true" />
    </div>
  );
}
