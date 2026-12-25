"use client";
// DEMO BRANCH ONLY: same names as the real actions, on the in-tab store.
import type { ActionResult } from "@/components/admin/shared";
import type { QuoteResult } from "@/lib/bk/types";
import { DEFAULT_TAXES, addDays, effectiveRate, nightsBetween, quoteFromNightly } from "@/lib/booking-engine/pricing";
import { freeOf, get, keysOf, matchedOf, set } from "./store";
/* eslint-disable @typescript-eslint/no-explicit-any */
const ok = { ok: true } as const;
let n = 10;
export async function setBaseRate(d: any): Promise<ActionResult> {
  set((s) => ({ ...s, types: s.types.map((t) => (t.id === d.room_type_id ? { ...t, base_rate_omr: d.base_rate_omr } : t)) }));
  return ok;
}
export async function saveRatePlan(d: any): Promise<ActionResult<{ id: string }>> {
  const id = d.id ?? `plan-${n++}`;
  set((s) => ({ ...s, plans: [{ ...d, id }, ...s.plans.filter((p) => p.id !== id)] }));
  return { ok: true, data: { id } };
}
export async function deleteRatePlan(d: any): Promise<ActionResult> {
  set((s) => ({ ...s, plans: s.plans.filter((p) => p.id !== d.id) }));
  return ok;
}
export async function bulkSetRate(d: any): Promise<ActionResult<{ created: number }>> {
  const ids: (string | null)[] = d.room_type_ids.length ? d.room_type_ids : [null];
  set((s) => ({ ...s, plans: [...ids.map((room_type_id) => ({ id: `plan-${n++}`, name: d.name || "New price", room_type_id, start_date: d.start_date, end_date: d.end_date, rate_omr: d.rate_omr, adjust_pct: d.adjust_pct, min_stay: 1, days_of_week: d.days_of_week, priority: 50 + n, is_active: true, created_at: String(n) }) as any), ...s.plans] }));
  return { ok: true, data: { created: ids.length } };
}
export async function stopSell(d: any): Promise<ActionResult<{ id: string }>> {
  set((s) => ({ ...s, blocks: [...s.blocks, { id: String(n++), room_id: null, kind: "stop_sell", reason: d.reason ?? null, ...d }] }));
  return { ok: true, data: { id: "x" } };
}
export async function saveChannel(d: any): Promise<ActionResult<{ id: string }>> {
  const id = d.id ?? `c${n++}`;
  const hold_back = Object.fromEntries(Object.entries(d.hold_back).filter(([, v]) => (v as number) > 0)) as Record<string, number>;
  set((s) => ({ ...s, channels: d.id ? s.channels.map((c) => (c.id === id ? { ...d, id, hold_back } : c)) : [...s.channels, { ...d, id, hold_back }] }));
  return { ok: true, data: { id } };
}
export async function removeChannel(d: any): Promise<ActionResult> {
  set((s) => ({ ...s, channels: s.channels.filter((c) => c.id !== d.id) }));
  return ok;
}
export async function tickChannelTask(d: any): Promise<ActionResult> {
  set((s) => {
    const typed = { ...s.typed };
    for (const k of keysOf(d)) typed[k] = { ...(typed[k] ?? { price: null, rooms: null }), [d.kind]: d.value };
    return { ...s, typed };
  });
  return ok;
}
export async function markChannelMatches(d: any): Promise<ActionResult> {
  set((s) => ({ ...s, typed: matchedOf(s, s.channels.find((c) => c.id === d.channel_id)!) }));
  return ok;
}
// Booking form
export type FreeRoom = { id: string; room_number: string; floor: string | null; bed_type: string | null };
export async function freeRooms(_: any): Promise<ActionResult<FreeRoom[]>> {
  return { ok: true, data: ["301", "302", "304"].map((room_number) => ({ id: room_number, room_number, floor: null, bed_type: null })) };
}
export async function quotePreview(d: any): Promise<ActionResult<QuoteResult>> {
  const s = get();
  const t = s.types.find((x) => x.id === d.roomTypeId)!;
  const dates = Array.from({ length: nightsBetween(d.checkIn, d.checkOut) }, (_, i) => addDays(d.checkIn, i));
  const nightly = dates.map((date) => ({ date, rate: effectiveRate(t.base_rate_omr, s.plans, t.id, date) }));
  const q = quoteFromNightly(nightly, DEFAULT_TAXES);
  return { ok: true, data: { ...q, check_in: d.checkIn, check_out: d.checkOut, addons: [], promo_valid: false, promo_code: null, available_count: Math.min(...dates.map((x) => freeOf(s, t, x))) } as any };
}
export async function createStaffBooking(_: any): Promise<ActionResult<{ id: string; ref: string }>> {
  return { ok: false, error: "This is an example, so nothing is saved." };
}
export async function createStaffChannelBooking(_: any): Promise<ActionResult<{ id: string; ref: string; overbooked: boolean }>> {
  return { ok: false, error: "This is an example, so nothing is saved." };
}
