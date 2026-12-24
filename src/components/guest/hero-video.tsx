"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { heroVideoButton, mayPlayHeroVideo, pickHeroVideo, type HeroVideoSources } from "@/lib/bk/hero-video";

// The silent, looping video behind the home-page headline. It sits on top of
// the hero photo, which the server renders as before: the photo is what paints
// first, and what stays when the clip cannot or should not play. The clip is
// only requested once the page itself has finished loading.
//
// A phone may refuse to start any clip by itself (an iPhone in Low Power Mode
// does) but still plays it when the visitor presses a button, so whenever the
// clip has not started a Play button is shown over the photo.

type NetworkInformation = { saveData?: boolean; effectiveType?: string };

/** The clip for this screen; `held` means it is not fetched or started until the visitor asks. */
type Clip = { src: string; held: boolean };

const NO_CLIP: Clip = { src: "", held: false };
/** How long the clip gets to start by itself before the Play button is offered. */
const START_GRACE_MS = 5000;

export function HeroVideo({ wide, phone, pauseLabel, playLabel }: HeroVideoSources & { pauseLabel: string; playLabel: string }) {
  const [clip, setClip] = useState<Clip>(NO_CLIP);
  const [shown, setShown] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [offered, setOffered] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  /** True while the clip may only move at the visitor's word: held back, or paused by them. */
  const waitForVisitor = useRef(false);

  // Choose the clip after the page has loaded, and again when the screen is turned.
  useEffect(() => {
    const upright = window.matchMedia("(max-aspect-ratio: 1/1)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection;
    const choose = () => {
      const src = pickHeroVideo({ wide, phone }, upright.matches);
      const held = !mayPlayHeroVideo({
        reducedMotion: reduced.matches,
        saveData: connection?.saveData,
        effectiveType: connection?.effectiveType,
      });
      setClip((now) => (now.src === src && now.held === held ? now : { src, held }));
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
    setShown(false);
    setPlaying(false);
    setOffered(clip.held);
    waitForVisitor.current = clip.held;
    const video = videoRef.current;
    if (!clip.src || !video) return;
    // Browsers refuse to start a clip on its own unless it is silent, so make
    // sure of it before the first attempt.
    video.muted = true;
    // PREVIEW ONLY, NEVER MERGE: refuse to start outside a tap, as an iPhone in Low Power Mode does.
    const realPlay = HTMLMediaElement.prototype.play;
    video.play = function () {
      const active = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive;
      return active ? realPlay.call(this) : Promise.reject(new DOMException("refused", "NotAllowedError"));
    };
    let onScreen = true;
    const play = () => {
      if (waitForVisitor.current || !onScreen || document.hidden) return;
      video.play().catch((err: unknown) => {
        // Refused: leave the photo and offer the button. Anything else (the
        // clip was paused while it was starting) sorts itself out on the next try.
        if (err instanceof DOMException && err.name === "NotAllowedError") setOffered(true);
      });
    };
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
    const late = window.setTimeout(() => setOffered(true), START_GRACE_MS);
    return () => {
      observer.disconnect();
      video.removeEventListener("canplay", play);
      document.removeEventListener("visibilitychange", play);
      window.clearTimeout(late);
    };
  }, [clip]);

  const button = heroVideoButton({ playing, shown, offered });

  function press() {
    const video = videoRef.current;
    if (!video) return;
    waitForVisitor.current = playing;
    // Started here, inside the tap itself: that is what a phone accepts when
    // it refuses clips that start by themselves.
    if (playing) video.pause();
    else video.play().catch(() => undefined);
  }

  if (!clip.src) return null;
  return (
    <>
      <div className={cn("absolute inset-0 transition-opacity duration-1000", shown ? "opacity-100" : "opacity-0")}>
        <video
          key={`${clip.src} ${clip.held}`}
          ref={videoRef}
          src={clip.src}
          muted
          loop
          playsInline
          disablePictureInPicture
          preload={clip.held ? "none" : "auto"}
          tabIndex={-1}
          aria-hidden="true"
          className="h-full w-full object-cover"
          onPlaying={() => {
            setPlaying(true);
            setShown(true);
          }}
          onPause={() => setPlaying(false)}
          onError={() => setClip(NO_CLIP)}
        />
        {/* A clip changes under the words, so the lower part, where they sit, is shaded a little more. */}
        <div className="absolute inset-0 bg-gradient-to-t from-ink/35 from-0% via-ink/35 via-40% to-transparent to-60%" aria-hidden="true" />
      </div>
      {button && (
        <button
          type="button"
          onClick={press}
          aria-label={button === "pause" ? pauseLabel : shown ? playLabel : undefined}
          className="absolute end-4 top-24 z-10 flex h-11 min-w-11 items-center justify-center gap-2 rounded-full border border-paper/50 bg-ink/30 text-paper transition-colors hover:bg-ink/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-300 sm:end-8 lg:bottom-36 lg:top-auto"
        >
          {button === "pause" ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className={cn("h-4 w-4", !shown && "ms-4")} aria-hidden="true" />}
          {/* Over the photo nothing says there is a video, so the button does. */}
          {!shown && <span className="pe-4 text-sm">{playLabel}</span>}
        </button>
      )}
    </>
  );
}
