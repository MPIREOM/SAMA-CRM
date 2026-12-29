"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { Link, useRouter } from "@/i18n/routing";
import { cn } from "@/lib/utils";

// Other dates or guests on the results page (owner, 29 Dec 2026: "the loading
// after they change the dates i dont like"). Nothing is taken away while the
// new prices are looked up: the rooms stay where they are, what depends on the
// dates fades back and can't be pressed, a thin gold line runs over the list,
// and the new prices come up in the same place.

const Search = createContext<{ busy: boolean; setAsking: (asking: boolean) => void; go: (move: () => void) => void } | null>(null);

/** Before the change is painted; on the server there is nothing to do. */
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function useStaySearch() {
  const search = useContext(Search);
  if (!search) throw new Error("useStaySearch needs <StaySearch> around it");
  return search;
}

/** Around the search bar and the results, so that both know when the prices on screen are for another stay. */
export function StaySearch({ children }: { children: ReactNode }) {
  /** The bar holds other dates or guests than the prices. */
  const [asking, setAsking] = useState(false);
  /** A link to other dates was pressed. */
  const [going, go] = useTransition();
  const busy = asking || going;
  const value = useMemo(() => ({ busy, setAsking, go }), [busy]);
  return <Search.Provider value={value}>{children}</Search.Provider>;
}

/** Everything that was true for the last search only. What fades is marked `data-fresh` (globals.css). */
export function StayResults({ children }: { children: ReactNode }) {
  const { busy } = useStaySearch();
  const ref = useRef<HTMLDivElement>(null);
  // Out of reach for a finger, the keyboard and screen readers: an old price can't be booked.
  useBeforePaint(() => {
    ref.current?.toggleAttribute("inert", busy);
  }, [busy]);
  return (
    <div ref={ref} aria-busy={busy} className={cn("g-results", busy && "is-busy")}>
      {children}
    </div>
  );
}

/** A link to the same page on other dates: the results wait in place, as they do for the bar. */
export function StayLink({ href, children, ...rest }: Omit<ComponentProps<typeof Link>, "onClick" | "scroll">) {
  const { go } = useStaySearch();
  const router = useRouter();
  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    // A new tab stays the browser's business.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    go(() => router.push(href as Parameters<typeof router.push>[0], { scroll: false }));
  }
  return (
    <Link href={href} onClick={onClick} {...rest}>
      {children}
    </Link>
  );
}

/** The rooms to choose from. They are in order of price, so new dates can move them: a room in a new place fades in there. */
export function RoomList({ order, className, children }: { order: string[]; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const before = useRef(order);
  const key = order.join("|");
  useBeforePaint(() => {
    const was = before.current;
    before.current = order;
    if (was.join("|") === key || !ref.current) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    Array.from(ref.current.children).forEach((li, i) => {
      if (was[i] === order[i]) return;
      if (!calm && typeof li.animate === "function") li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 450, easing: "ease-out" });
      // A row of photos that was moved starts at its first photo again: let its dots know.
      li.querySelectorAll("[data-photos]").forEach((el) => el.dispatchEvent(new Event("scroll")));
    });
    // `order` is a new array on every render; its content is `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return (
    <ul ref={ref} className={cn("[overflow-anchor:none]", className)}>
      {children}
    </ul>
  );
}
