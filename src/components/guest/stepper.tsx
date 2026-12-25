"use client";

import { useRef } from "react";
import { Minus, Plus } from "lucide-react";

// Minus, a number, plus. At the limit the button stays reachable and says why
// (onLimit), instead of going quiet.

export function Stepper({
  value,
  min,
  max,
  onChange,
  onLimit,
  labels,
  labelledBy,
  id,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  onLimit?: (at: "min" | "max") => void;
  /** Names for a screen reader. */
  labels: { less: string; more: string; value?: string };
  labelledBy?: string;
  id?: string;
}) {
  const last = useRef(value);
  const dir = useRef<"up" | "down" | undefined>(undefined);
  if (value !== last.current) {
    dir.current = value < last.current ? "down" : "up";
    last.current = value;
  }

  function step(by: 1 | -1) {
    const next = value + by;
    if (next < min || next > max) onLimit?.(by < 0 ? "min" : "max");
    else onChange(next);
  }

  return (
    // Minus stays on the left in both languages, as on a phone's own controls.
    <div className="g-stepper" role="group" aria-labelledby={labelledBy} dir="ltr">
      <button type="button" onClick={() => step(-1)} aria-disabled={value <= min} aria-label={labels.less}>
        <Minus className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
      </button>
      <output id={id} aria-live="polite" aria-label={labels.value} data-dir={dir.current}>
        <b key={value}>{value}</b>
      </output>
      <button type="button" onClick={() => step(1)} aria-disabled={value >= max} aria-label={labels.more}>
        <Plus className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
      </button>
    </div>
  );
}
