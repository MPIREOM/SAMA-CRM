"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// A press that found something missing: the button reads "Try again" for a
// moment, then goes back to its own label.

const SHOWN_MS = 1500;

export function useTryAgain(): [bad: boolean, miss: () => void] {
  const [bad, setBad] = useState(false);
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const miss = useCallback(() => {
    setBad(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setBad(false), SHOWN_MS);
  }, []);
  return [bad, miss];
}
