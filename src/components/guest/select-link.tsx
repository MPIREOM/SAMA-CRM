"use client";

import { useEffect, useRef, useState, useTransition, type ComponentProps, type MouseEvent } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight } from "lucide-react";
import { Link, useRouter } from "@/i18n/routing";
import { armOpening, disarmOpening } from "./opening";

// "Select" on a room. The booking page takes a moment to come, so the button
// closes to a turning ring until it is there, then the page opens out of it.

/** A page that is there sooner needs no ring. */
const RING_AFTER_MS = 150;

export function SelectLink({ href, label }: { href: Exclude<ComponentProps<typeof Link>["href"], string>; label: string }) {
  const t = useTranslations("search");
  const router = useRouter();
  const ref = useRef<HTMLAnchorElement>(null);
  const [pending, startTransition] = useTransition();
  const [ring, setRing] = useState(false);

  useEffect(() => {
    if (!pending) {
      setRing(false);
      return;
    }
    const timer = window.setTimeout(() => setRing(true), RING_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [pending]);
  useEffect(() => disarmOpening, []);

  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    // A new tab stays the browser's business.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    if (pending) return;
    armOpening(ref.current);
    startTransition(() => router.push(href));
  }

  return (
    <>
      <Link ref={ref} href={href} onClick={onClick} aria-busy={ring || undefined} className="g-btn-primary w-full">
        <span>{label}</span>
        <ArrowRight className="g-btn-arrow" strokeWidth={1.7} aria-hidden="true" />
      </Link>
      <span role="status" className="sr-only">
        {ring ? t("checking") : ""}
      </span>
    </>
  );
}
