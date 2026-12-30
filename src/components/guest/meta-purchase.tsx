"use client";

import { useEffect } from "react";
import type { MetaPurchase as Purchase } from "@/lib/meta/pixel";
import { reportBooking } from "./meta-tracking";

/** On the page a guest sees right after booking. Shows nothing. */
export function MetaPurchase({ purchase, locale }: { purchase: Purchase; locale: string }) {
  useEffect(() => reportBooking(purchase, locale), [purchase, locale]);
  return null;
}
