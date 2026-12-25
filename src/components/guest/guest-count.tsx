"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { MAX_ADULTS, MAX_CHILDREN } from "./schemas";
import { Stepper } from "./stepper";

// Adults or children in the booking box: the name and a minus / plus. One full
// line on a phone, a column of the bar on a computer (`column`).

export type GuestLimit = "min" | "max";

export function GuestCount({
  kind,
  value,
  onChange,
  onLimit,
  column = false,
  className,
}: {
  kind: "adults" | "children";
  value: number;
  onChange: (value: number) => void;
  /** The guest pressed past the end; the box says why. */
  onLimit: (at: GuestLimit) => void;
  column?: boolean;
  className?: string;
}) {
  const t = useTranslations("widget");
  const id = useId();
  const adults = kind === "adults";
  return (
    <div className={cn("col-span-2 flex items-center justify-between gap-3 px-5 py-2.5 sm:px-6", column && "lg:col-span-1 lg:flex-col lg:items-start lg:justify-center lg:gap-1.5 lg:px-4", className)}>
      <span id={id} className={cn("g-cell-label text-base", column && "lg:ps-2 lg:text-sm")}>
        {t(kind)}
      </span>
      <Stepper
        value={value}
        min={adults ? 1 : 0}
        max={adults ? MAX_ADULTS : MAX_CHILDREN}
        onChange={onChange}
        // Fewer than no children needs no explaining.
        onLimit={(at) => (at === "max" || adults) && onLimit(at)}
        labels={{ less: t(adults ? "lessAdults" : "lessChildren"), more: t(adults ? "moreAdults" : "moreChildren"), value: t(kind) }}
        labelledBy={id}
      />
    </div>
  );
}
