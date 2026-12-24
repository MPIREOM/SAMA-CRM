"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { mayPlayHeroVideo, pickHeroVideo, type HeroVideoSources } from "@/lib/bk/hero-video";

// The silent, looping video behind the home-page headline. It sits on top of
// the hero photo, which the server renders as before: the photo is what paints
// first, and what stays when the clip cannot or should not play. The clip is
// only requested once the page itself has finished loading.

type NetworkInformation = { saveData?: boolean; effectiveType?: string };

export function HeroVideo({ wide, phone, pauseLabel, playLabel }: HeroVideoSources & { pauseLabel: string; playLabel: string }) {
  const [src, setSrc] = useState("");
  const [showing, setShowing] = useState(false);
  const [paused, setPaused] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const pausedByVisitor = useRef(false);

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
    let onScreen = true;
    const play = () => {
      if (pausedByVisitor.current || !onScreen || document.hidden) return;
      video.play().catch((err: unknown) => {
        // Refused (an iPhone in Low Power Mode): the photo stays.
        if (err instanceof DOMException && err.name === "NotAllowedError") setSrc("");
      });
    };
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = Boolean(entry?.isIntersecting);
      if (onScreen) play();
      else video.pause();
    });
    observer.observe(video);
    // Phones stop a clip when the visitor switches apps and do not restart it.
    document.addEventListener("visibilitychange", play);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", play);
    };
  }, [src]);

  function toggle() {
    const video = videoRef.current;
    if (!video) return;
    pausedByVisitor.current = !paused;
    setPaused(!paused);
    if (paused) void video.play().catch(() => undefined);
    else video.pause();
  }

  if (!src) return null;
  return (
    <>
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
          className="h-full w-full object-cover"
          onPlaying={() => setShowing(true)}
          onError={() => setSrc("")}
        />
        {/* A clip changes under the words, so the lower part, where they sit, is shaded a little more. */}
        <div className="absolute inset-0 bg-gradient-to-t from-ink/35 from-0% via-ink/35 via-40% to-transparent to-60%" aria-hidden="true" />
      </div>
      {showing && (
        <button
          type="button"
          onClick={toggle}
          aria-label={paused ? playLabel : pauseLabel}
          className="absolute end-4 top-24 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-paper/50 bg-ink/30 text-paper transition-colors hover:bg-ink/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300 sm:end-8 lg:bottom-36 lg:top-auto"
        >
          {paused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
        </button>
      )}
    </>
  );
}
