"use client";

import { useId, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

// A date in the booking box: the date in words, and the phone's own date
// field, invisible, over the whole cell. Used by both booking boxes, so a date
// looks and works the same everywhere.

const CELL = "relative flex min-w-0 flex-col justify-center gap-1.5 border-ink-line px-5 py-3.5 transition-colors duration-300 hover:bg-paper-100 sm:px-6";
/** The native control lies over the whole cell: the cell shows the value, the control takes the tap, the keys and the screen reader. */
const CONTROL = "peer absolute inset-0 h-full w-full min-w-0 cursor-pointer appearance-none text-base opacity-0";

function Cell({ id, label, text, className, children }: { id: string; label: string; text: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn(CELL, className)}>
      <span className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="g-cell-label">
          {label}
        </label>
        <ChevronDown className="hidden h-4 w-4 shrink-0 text-ink-mute min-[360px]:block" aria-hidden="true" />
      </span>
      {/* A size down on narrow phones, so a full date keeps to one line. */}
      <span className="g-h4 text-[1.25rem] leading-none tabular-nums min-[420px]:text-[1.375rem]" aria-hidden="true">
        {text}
      </span>
      {children}
      <span className="pointer-events-none absolute inset-1 rounded-[24px] ring-inset ring-gold-500 peer-focus-visible:ring-2" aria-hidden="true" />
    </div>
  );
}

export function DateCell({
  label,
  text,
  value,
  min,
  max,
  onChange,
  autoFocus,
  className,
}: {
  label: string;
  text: string;
  value: string;
  min: string;
  max: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  className?: string;
}) {
  const id = useId();
  const openPicker = (el: HTMLInputElement) => {
    try {
      el.showPicker();
    } catch {
      // Older browsers: the field still takes the arrow keys and typed dates.
    }
  };
  return (
    <Cell id={id} label={label} text={text} className={className}>
      <input
        id={id}
        type="date"
        required
        autoFocus={autoFocus}
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value)}
        // Phones open their picker on a tap. With a mouse only the small calendar icon does, and it is not visible here.
        onClick={(e) => {
          if (window.matchMedia("(pointer: fine)").matches) openPicker(e.currentTarget);
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          openPicker(e.currentTarget);
        }}
        className={CONTROL}
      />
    </Cell>
  );
}
