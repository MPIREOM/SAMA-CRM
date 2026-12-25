"use client";

import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

// A date in the booking box: a button with the date in words that opens the
// stay calendar. Used by both booking boxes, so a date looks and works the
// same everywhere.

export function DateCell({
  label,
  text,
  open,
  onOpen,
  autoFocus,
  className,
}: {
  label: string;
  text: string;
  /** The calendar is open for this end of the stay. */
  open: boolean;
  onOpen: () => void;
  autoFocus?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      autoFocus={autoFocus}
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-expanded={open}
      className={cn(
        "g-tap group relative flex min-w-0 cursor-pointer flex-col justify-center gap-1.5 border-ink-line px-5 py-3.5 text-start transition-colors duration-300 hover:bg-paper-100 focus-visible:outline-none data-[dn]:bg-gold-200 sm:px-6",
        className
      )}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className="g-cell-label">{label}</span>
        <ChevronDown className="hidden h-4 w-4 shrink-0 text-ink-mute min-[360px]:block" aria-hidden="true" />
      </span>
      {/* A size down on narrow phones, so a full date keeps to one line. */}
      <span className="g-h4 text-[1.25rem] lining-nums leading-none min-[420px]:text-[1.375rem]">{text}</span>
      <span className="pointer-events-none absolute inset-1 rounded-[24px] ring-inset ring-gold-500 group-focus-visible:ring-2" aria-hidden="true" />
    </button>
  );
}
