"use client";
// DEMO BRANCH ONLY: the prices screen on example data, in the visitor's own tab. Nothing is saved.
import { useSyncExternalStore } from "react";
import { DEFAULT_CHANNELS, type BookingChannel } from "@/lib/booking-engine/channels";
import { addDays } from "@/lib/booking-engine/pricing";
import { muscatToday } from "@/lib/booking-engine/dates";
import type { RateBlock, RatePlanRow, RateType } from "../rates/rates-view";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const T = (n: number, name_en: string, name_ar: string, base_rate_omr: number, rooms: number) => ({ id: id(n), name_en, name_ar, base_rate_omr, sort_order: n, is_active: true, rooms });
export const TYPES = [
  T(1, "Deluxe Room — Mountain & Sunset View", "غرفة ديلوكس — إطلالة الجبل والغروب", 50, 14),
  T(2, "Deluxe Room — City & Sunrise View", "غرفة ديلوكس — إطلالة المدينة والشروق", 40, 14),
  T(3, "Family Deluxe Room", "غرفة ديلوكس عائلية", 70, 8),
  T(4, "Chalet", "شاليه", 65, 14),
  T(5, "Sama Suite — Mountain View", "جناح سما — إطلالة الجبل", 95, 5),
  T(6, "Sama Suite — City View", "جناح سما — إطلالة المدينة", 90, 5),
];
export const today = muscatToday();
const plan = (n: number, over: Partial<RatePlanRow>): RatePlanRow =>
  ({ id: `plan-${n}`, name: "Weekend", room_type_id: null, start_date: addDays(today, -60), end_date: addDays(today, 600), rate_omr: null, adjust_pct: 20, min_stay: 1, days_of_week: [4, 5], priority: 10, is_active: true, created_at: "", updated_at: "", created_by: null, ...over }) as RatePlanRow;

interface State {
  types: (RateType & { rooms: number })[];
  plans: RatePlanRow[];
  blocks: RateBlock[];
  channels: BookingChannel[];
  sold: { type: string; from: string; nights: number; rooms: number }[];
}
const free = (s: State, t: { id: string; rooms: number }, d: string) =>
  s.blocks.some((b) => b.room_type_id === t.id && b.start_date <= d && b.end_date > d)
    ? 0
    : Math.max(0, t.rooms - s.sold.filter((x) => x.type === t.id && x.from <= d && addDays(x.from, x.nights) > d).reduce((n, x) => n + x.rooms, 0));
function first(): State {
  const channels = DEFAULT_CHANNELS.map((c) => (c.id === "booking-com" ? { ...c, percent: 15 } : c));
  const s: State = {
    types: TYPES,
    plans: [plan(1, {})],
    blocks: [],
    channels,
    sold: [
      { type: id(1), from: addDays(today, 0), nights: 7, rooms: 14 },
      { type: id(2), from: addDays(today, 1), nights: 5, rooms: 9 },
      { type: id(3), from: addDays(today, 2), nights: 4, rooms: 3 },
      { type: id(4), from: addDays(today, 0), nights: 6, rooms: 12 },
      { type: id(5), from: addDays(today, 5), nights: 3, rooms: 2 },
    ],
  };
  // Since then: rooms sold on the website and by phone, and a new price.
  return {
    ...s,
    sold: [...s.sold, { type: id(3), from: addDays(today, 9), nights: 2, rooms: 1 }, { type: id(5), from: addDays(today, 12), nights: 2, rooms: 3 }],
    plans: [plan(2, { name: "New weekend price", room_type_id: id(4), rate_omr: 85, adjust_pct: null, priority: 50, start_date: addDays(today, 20), end_date: addDays(today, 80) }), ...s.plans],
  };
}
let state = first();
const subs = new Set<() => void>();
export const set = (fn: (s: State) => State) => {
  state = fn(state);
  subs.forEach((f) => f());
};
export const get = () => state;
export const useDemo = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => state,
    () => state
  );
export const freeOf = free;
