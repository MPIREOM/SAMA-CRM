import "server-only";

import { cache } from "react";
import { createPublicClient } from "@/lib/supabase/public";
import { quoteFromNightly, roundingOf } from "@/lib/booking-engine/pricing";
import type { BkAddon, BkRoomType, Json } from "@/lib/database.types";
import type { AddonSelection, AvailabilityRow, QuoteResult } from "./types";

// Public catalogue + availability reads for the guest site (anon key, RLS).

export const getRoomTypes = cache(async (): Promise<BkRoomType[]> => {
  const supabase = createPublicClient();
  const { data, error } = await supabase
    .from("bk_room_types")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error) throw new Error(`bk_room_types read failed: ${error.message}`);
  return data ?? [];
});

export const getRoomTypeBySlug = cache(async (slug: string): Promise<BkRoomType | null> => {
  const types = await getRoomTypes();
  return types.find((t) => t.slug === slug) ?? null;
});

/** Active add-ons (APEX Zipline, transfers) for the guest site. */
export const getAddons = cache(async (): Promise<BkAddon[]> => {
  const supabase = createPublicClient();
  const { data, error } = await supabase
    .from("bk_addons")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error) throw new Error(`bk_addons read failed: ${error.message}`);
  // PICTURES ONLY, never merge: the row migration 0029 will add.
  const row = { ...(data ?? [])[0], id: "zz", slug: "extra-bed", kind: "other", unit: "per_night", name_en: "Extra bed", name_ar: "سرير إضافي", tagline_en: "One more bed in your room for the whole stay", tagline_ar: "سرير إضافي واحد في غرفتكم طوال الإقامة", description_en: "", description_ar: "", price_omr: 10, max_quantity: 1, taxable: true, requires_note: false, image: null, details: {}, is_active: true, sort_order: 5 } as BkAddon;
  return [...(data ?? []), row].sort((a, b) => a.sort_order - b.sort_order);
});

export const getAddonBySlug = cache(async (slug: string): Promise<BkAddon | null> => {
  const addons = await getAddons();
  return addons.find((a) => a.slug === slug) ?? null;
});

export type AvailabilityError =
  | "invalid_dates"
  | "past_date"
  | "too_many_nights"
  | "unknown";

export async function searchAvailability(
  checkIn: string,
  checkOut: string,
  adults: number,
  children: number
): Promise<{ rows: AvailabilityRow[]; error: null } | { rows: null; error: AvailabilityError }> {
  const supabase = createPublicClient();
  const { data, error } = await supabase.rpc("bk_availability", {
    p_check_in: checkIn,
    p_check_out: checkOut,
    p_adults: adults,
    p_children: children,
  });
  if (error) {
    const code = error.message;
    if (code.includes("invalid_dates")) return { rows: null, error: "invalid_dates" };
    if (code.includes("past_date")) return { rows: null, error: "past_date" };
    if (code.includes("too_many_nights")) return { rows: null, error: "too_many_nights" };
    return { rows: null, error: "unknown" };
  }
  const rows = (data ?? []).map((r) => ({
    room_type_id: r.room_type_id,
    slug: r.slug,
    available_count: Number(r.available_count),
    nightly: (Array.isArray(r.nightly) ? r.nightly : []) as { date: string; rate: number }[],
    room_subtotal: Number(r.room_subtotal),
    min_stay: Number(r.min_stay),
    min_stay_ok: Boolean(r.min_stay_ok),
    fits_capacity: Boolean(r.fits_capacity),
  }));
  return { rows, error: null };
}

export async function getQuote(params: Parameters<typeof liveQuote>[0]): Promise<Awaited<ReturnType<typeof liveQuote>>> {
  // PICTURES ONLY, never merge: prices the bed as bk_quote will.
  const bed = (params.addons ?? []).find((a) => a.slug === "extra-bed" && a.quantity > 0);
  const res = await liveQuote({ ...params, addons: (params.addons ?? []).filter((a) => a.slug !== "extra-bed") });
  if (!bed || !res.quote) return res;
  const q = res.quote;
  const line = { addon_id: "zz", slug: "extra-bed", kind: "other", name_en: "Extra bed", name_ar: "سرير إضافي", unit: "per_night", quantity: 1, unit_price: 10, total: 10 * q.nights, taxable: true, note: null } as (typeof q.addons)[number];
  const addons = [...q.addons, line];
  const m = quoteFromNightly(q.nightly, q.taxes, q.discount_pct, addons as never);
  return { quote: { ...q, addons, addons_total: m.addons_total, service_charge: m.service_charge, tourism_fee: m.tourism_fee, municipality_fee: m.municipality_fee, vat: m.vat, rounding: m.rounding, total: m.total }, error: null };
}

async function liveQuote(params: {
  roomTypeId: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  promoCode?: string | null;
  addons?: AddonSelection[] | null;
}): Promise<{ quote: QuoteResult; error: null } | { quote: null; error: string }> {
  const supabase = createPublicClient();
  const addons = (params.addons ?? []).filter((a) => a.quantity > 0);
  const { data, error } = await supabase.rpc("bk_quote", {
    p_room_type_id: params.roomTypeId,
    p_check_in: params.checkIn,
    p_check_out: params.checkOut,
    p_adults: params.adults,
    p_children: params.children,
    p_promo_code: params.promoCode ?? undefined,
    p_addons: addons.length > 0 ? (addons as unknown as Json) : undefined,
  });
  if (error) return { quote: null, error: error.message };
  const q = data as unknown as QuoteResult;
  const rounding = roundingOf({
    room_subtotal: Number(q.room_subtotal),
    discount: Number(q.discount),
    addons_total: Number(q.addons_total ?? 0),
    service_charge: Number(q.service_charge),
    tourism_fee: Number(q.tourism_fee),
    municipality_fee: Number(q.municipality_fee ?? 0),
    vat: Number(q.vat),
    total: Number(q.total),
  });
  return {
    quote: {
      ...q,
      rounding,
      room_subtotal: Number(q.room_subtotal),
      discount: Number(q.discount),
      discount_pct: Number(q.discount_pct),
      service_charge: Number(q.service_charge),
      tourism_fee: Number(q.tourism_fee),
      municipality_fee: Number(q.municipality_fee ?? 0),
      vat: Number(q.vat),
      total: Number(q.total),
      addons_total: Number(q.addons_total ?? 0),
      addons: (q.addons ?? []).map((a) => ({
        ...a,
        quantity: Number(a.quantity),
        unit_price: Number(a.unit_price),
        total: Number(a.total),
        taxable: Boolean(a.taxable),
        note: a.note ?? null,
      })),
      available_count: Number(q.available_count),
      web_available_count: Number(q.web_available_count ?? q.available_count),
      min_stay: Number(q.min_stay),
      nightly: (q.nightly ?? []).map((n) => ({ date: n.date, rate: Number(n.rate) })),
    },
    error: null,
  };
}
