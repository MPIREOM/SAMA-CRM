"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Link } from "@/i18n/routing";
import { cn } from "@/lib/utils";
import { Lightbox } from "./lightbox";
import { n } from "./lib";

// A room's photos in one frame that follows the finger (native scroll with
// snap points, so it feels like the phone's own photo app and mirrors itself
// in Arabic), with two round arrows over it. A tap opens the room page
// when `href` is set, else the full-screen viewer. Only the photo on show and
// the one after it are fetched.

export function PhotoSwiper({
  images,
  name,
  sizes,
  priority = false,
  className,
  href,
  index,
  onChange,
  dots = true,
  children,
}: {
  images: string[];
  name: string;
  sizes: string;
  priority?: boolean;
  /** The frame: its aspect ratio or height, and rounding. */
  className?: string;
  /** Card mode: every photo links here, and the card's own link carries the name. */
  href?: string;
  /** Controlled photo (a thumbnail strip beside the frame). */
  index?: number;
  onChange?: (index: number) => void;
  dots?: boolean;
  /** Tags laid over the photo; they never take the tap. */
  children?: ReactNode;
}) {
  const t = useTranslations("rooms");
  const track = useRef<HTMLDivElement>(null);
  const shown = useRef(0);
  /** Photo a click asked for; the ones passed on the way there are not reported. */
  const target = useRef<number | null>(null);
  const [own, setOwn] = useState(0);
  const [seen, setSeen] = useState(0);
  const [open, setOpen] = useState(false);
  const total = images.length;
  const current = Math.min(index ?? own, total - 1);

  function report(i: number) {
    shown.current = i;
    setOwn(i);
    setSeen((s) => Math.max(s, i));
    onChange?.(i);
  }

  function scrollTo(i: number, atOnce = false) {
    const el = track.current;
    if (!el) return;
    const next = Math.min(Math.max(i, 0), total - 1);
    const dir = getComputedStyle(el).direction === "rtl" ? -1 : 1;
    const jump = atOnce || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.current = jump ? null : next;
    report(next);
    el.scrollTo({ left: dir * next * el.clientWidth, behavior: jump ? "auto" : "smooth" });
  }

  // A thumbnail or the full-screen viewer moved to another photo: follow it.
  const follow = useRef(scrollTo);
  follow.current = scrollTo;
  useEffect(() => {
    if (index !== undefined && index !== shown.current) follow.current(index);
  }, [index]);

  function onScroll() {
    const el = track.current;
    if (!el || el.clientWidth === 0) return;
    const i = Math.min(Math.round(Math.abs(el.scrollLeft) / el.clientWidth), total - 1);
    if (target.current !== null) {
      if (i !== target.current) return;
      target.current = null;
    }
    if (i !== shown.current) report(i);
  }

  // On a card a finger swipes and a tap opens the room, so only a mouse gets arrows there.
  const arrow = cn(
    "g-icon absolute top-1/2 z-10 -mt-6 disabled:hidden",
    href && "hidden opacity-0 focus-visible:opacity-100 group-hover/photos:opacity-100 [@media(hover:hover)]:inline-flex"
  );

  return (
    <div className={cn("g-frame g-zoom group/photos", className)}>
      <div
        ref={track}
        data-photos=""
        onScroll={onScroll}
        onTouchStart={() => (target.current = null)}
        className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain scrollbar-none"
      >
        {images.map((src, i) => {
          const photo =
            i <= seen + 1 ? (
              <Image src={src} alt={href ? "" : t("imageAlt", { name, n: n(i + 1) })} fill priority={priority && i === 0} sizes={sizes} className="object-cover" />
            ) : null;
          const slide = "g-focus-inset relative block h-full w-full shrink-0 snap-start snap-always overflow-hidden";
          return href ? (
            <Link key={src} href={href} tabIndex={-1} aria-hidden="true" className={slide}>
              {photo}
            </Link>
          ) : (
            <button
              key={src}
              type="button"
              tabIndex={i === current ? 0 : -1}
              aria-hidden={i !== current}
              aria-label={t("openPhoto", { n: n(i + 1), total: n(total) })}
              onClick={() => setOpen(true)}
              className={cn(slide, "cursor-zoom-in")}
            >
              {photo}
            </button>
          );
        })}
      </div>

      <div className="pointer-events-none absolute inset-0 z-[5]">
        {children}
        {dots && total > 1 && (
          <div className="absolute inset-x-0 bottom-0 flex justify-center gap-1.5 bg-gradient-to-t from-ink/45 to-transparent pb-3.5 pt-8" aria-hidden="true">
            {images.map((src, i) => (
              <span key={src} className={cn("h-[9px] w-[9px] rounded-full border-[1.5px] border-white transition-colors duration-300", i === current && "bg-white")} />
            ))}
          </div>
        )}
      </div>

      {total > 1 && (
        <>
          <button type="button" tabIndex={href ? -1 : 0} aria-hidden={href ? true : undefined} aria-label={t("prevPhoto")} disabled={current === 0} onClick={() => scrollTo(current - 1)} className={cn(arrow, "start-3 sm:start-4")}>
            <ArrowLeft className="h-5 w-5 rtl:rotate-180" strokeWidth={1.7} aria-hidden="true" />
          </button>
          <button type="button" tabIndex={href ? -1 : 0} aria-hidden={href ? true : undefined} aria-label={t("nextPhoto")} disabled={current === total - 1} onClick={() => scrollTo(current + 1)} className={cn(arrow, "end-3 sm:end-4")}>
            <ArrowRight className="h-5 w-5 rtl:rotate-180" strokeWidth={1.7} aria-hidden="true" />
          </button>
        </>
      )}

      {!href && <Lightbox images={images} name={name} index={open ? current : null} onClose={() => setOpen(false)} onChange={(i) => scrollTo(i, true)} />}
    </div>
  );
}
