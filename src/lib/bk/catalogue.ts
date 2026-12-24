import "server-only";

import { cache } from "react";
import { createPublicClient } from "@/lib/supabase/public";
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
// PREVIEW ONLY, never merge: the three meals as migration 0018 will add them, without touching the live database.
const PREVIEW_MEALS = (
  [
    ["breakfast", "Breakfast", "الإفطار", "7 AM to 10 AM at Sama Restaurant", "من 7 إلى 10 صباحاً في مطعم سما", 5, "restaurant-view"],
    ["lunch", "Lunch", "الغداء", "12 PM to 3 PM at Sama Restaurant", "من 12 ظهراً إلى 3 عصراً في مطعم سما", 7, "restaurant-new"],
    ["dinner", "Dinner", "العشاء", "7 PM to 10 PM at Sama Restaurant", "من 7 إلى 10 مساءً في مطعم سما", 7, "restaurant-detail"],
  ] as const
).map(
  ([slug, name_en, name_ar, tagline_en, tagline_ar, price_omr, photo], i): BkAddon => ({
    id: `preview-${slug}`, slug, kind: "meal", name_en, name_ar, tagline_en, tagline_ar, description_en: null, description_ar: null,
    price_omr, unit: "per_night", max_quantity: 1, taxable: true, requires_note: false, note_hint_en: null, note_hint_ar: null,
    image: `/images/hotel/${photo}.jpg`, details: {}, is_active: true, sort_order: i + 1, created_at: "", updated_at: "",
  })
);

export const getAddons = cache(async (): Promise<BkAddon[]> => {
  const supabase = createPublicClient();
  const { data, error } = await supabase
    .from("bk_addons")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error) throw new Error(`bk_addons read failed: ${error.message}`);
  return [...PREVIEW_MEALS, ...(data ?? [])];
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

export async function getQuote(params: {
  roomTypeId: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  promoCode?: string | null;
  addons?: AddonSelection[] | null;
}): Promise<{ quote: QuoteResult; error: null } | { quote: null; error: string }> {
  const supabase = createPublicClient();
  const meals = PREVIEW_MEALS.filter((m) => (params.addons ?? []).some((a) => a.slug === m.slug && a.quantity > 0));
  const addons = (params.addons ?? []).filter((a) => a.quantity > 0 && !PREVIEW_MEALS.some((m) => m.slug === a.slug));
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
  if (meals.length > 0) {
    const nights = (q.nightly ?? []).length;
    const extra = meals.reduce((s, m) => s + Number(m.price_omr) * nights, 0);
    const taxable = Number(q.room_subtotal) - Number(q.discount) + (q.addons ?? []).filter((a) => a.taxable).reduce((s, a) => s + Number(a.total), 0) + extra;
    const r3 = (x: number) => Math.round(x * 1000 + 1e-9) / 1000;
    const untaxed = (q.addons ?? []).filter((a) => !a.taxable).reduce((s, a) => s + Number(a.total), 0);
    q.service_charge = r3(taxable * 0.08);
    q.tourism_fee = r3(taxable * 0.04);
    q.vat = r3((taxable + q.service_charge + q.tourism_fee) * 0.05);
    q.total = r3(taxable + q.service_charge + q.tourism_fee + q.vat + untaxed);
    q.addons = [
      ...meals.map((m) => ({ addon_id: m.id, slug: m.slug, kind: "meal" as const, name_en: m.name_en, name_ar: m.name_ar, unit: "per_night" as const, quantity: 1, unit_price: Number(m.price_omr), total: Number(m.price_omr) * nights, taxable: true, note: null })),
      ...(q.addons ?? []),
    ];
  }
  return {
    quote: {
      ...q,
      room_subtotal: Number(q.room_subtotal),
      discount: Number(q.discount),
      discount_pct: Number(q.discount_pct),
      service_charge: Number(q.service_charge),
      tourism_fee: Number(q.tourism_fee),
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
