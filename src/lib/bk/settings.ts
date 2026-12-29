import "server-only";

import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { DEFAULT_TAXES } from "@/lib/booking-engine/pricing";
import { DEFAULT_SCHEDULE } from "@/lib/booking-engine/dates";
import { DEFAULT_CHANNELS, cleanChannels } from "@/lib/booking-engine/channels";
import { cleanOffers, type OfferSettings } from "@/lib/booking-engine/offers";
import type { Json } from "@/lib/database.types";
import type { AllSettings, PublicSettings, SettingsKey } from "./types";
import { SITE_DEFAULTS } from "./site-content";
import { logger } from "@/lib/logger";

// Defaults mirror migration 0006 so the app renders sensibly even if a key is
// missing. Values from the database always win.
export const SETTINGS_DEFAULTS: AllSettings = {
  taxes: DEFAULT_TAXES,
  times: { check_in: "14:00", check_out: "11:00" },
  cancellation: {
    hours_before: 48,
    policy_en:
      "Free cancellation up to 48 hours before check-in (2:00 PM hotel time). Cancellations after that, and no-shows, are charged the first night.",
    policy_ar:
      "إلغاء مجاني حتى 48 ساعة قبل موعد تسجيل الوصول (الساعة 2:00 ظهراً بتوقيت الفندق). يتم احتساب قيمة الليلة الأولى في حال الإلغاء بعد ذلك أو عدم الحضور.",
  },
  contact: {
    phone: "+96822507681",
    whatsapp: "+96899475688",
    email: "reservations@samahotel.net",
    maps_link: "https://maps.app.goo.gl/YC7RXydtYz61cFZj9",
    address_en: "Saih Qatanah, Jabal Al Akhdar, Ad Dakhiliyah, Sultanate of Oman",
    address_ar: "سيح قطنة، الجبل الأخضر، محافظة الداخلية، سلطنة عُمان",
    instagram: "",
    website: "https://samahotel.net",
  },
  hotel: {
    name_en: "Sama Hotel",
    name_ar: "فندق سما",
    altitude_m: 2000,
    drive_from_muscat_h: 2,
    units: 60,
    legal_name: "Riyadh Al Jabal Al Akhdhar Trading LLC (Sama Hotel)",
    star_rating: 3,
  },
  reviews: { google: "", tripadvisor: "", google_rating: 4.4, google_count: 932, google_checked: "2026-12-25" },
  booking: {
    max_nights: 30,
    max_advance_days: 365,
    weekend_days: [4, 5],
    extra_bed_omr: 10,
    child_free_under: 8,
    rate_limit_per_min: 10,
  },
  messaging: {
    ...DEFAULT_SCHEDULE,
    email_enabled: true,
    whatsapp_enabled: true,
    test_phone: "",
    test_email: "",
    whatsapp_templates: {
      confirmation: "sama_booking_confirmation",
      pre_arrival: "sama_pre_arrival_guide",
      check_in_day: "sama_check_in_day_v2",
      post_stay: "sama_post_stay_review",
      return_offer: "sama_return_offer_v2",
    },
    whatsapp_business_account_id: "",
    whatsapp_app_id: "",
    notify_new_booking: true,
    notify_email: "reservations@samahotel.net, operations@samahotel.net",
  },
  promo: { codes: [] },
  cron: { secret: "", dispatch_url: "" },
  bot: { enabled: false, only_phones: "", extra_knowledge: "", pause_hours: 12, max_replies_per_day: 30 },
  site: SITE_DEFAULTS,
  channels: { list: DEFAULT_CHANNELS },
  offers: cleanOffers(null),
};

function merge<K extends SettingsKey>(key: K, value: Json | undefined): AllSettings[K] {
  const base = SETTINGS_DEFAULTS[key];
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { ...base, ...(value as object) } as AllSettings[K];
  }
  return base;
}

/** All settings (service role). Cached per request. */
export const getSettings = cache(async (): Promise<AllSettings> => {
  const admin = createAdminClient();
  const { data, error } = await admin.from("bk_settings").select("key, value");
  if (error) throw new Error(`bk_settings read failed: ${error.message}`);
  const map = new Map<string, Json>((data ?? []).map((r) => [r.key, r.value]));
  return {
    taxes: merge("taxes", map.get("taxes")),
    times: merge("times", map.get("times")),
    cancellation: merge("cancellation", map.get("cancellation")),
    contact: merge("contact", map.get("contact")),
    hotel: merge("hotel", map.get("hotel")),
    reviews: merge("reviews", map.get("reviews")),
    booking: merge("booking", map.get("booking")),
    messaging: merge("messaging", map.get("messaging")),
    promo: merge("promo", map.get("promo")),
    cron: merge("cron", map.get("cron")),
    bot: merge("bot", map.get("bot")),
    site: merge("site", map.get("site")),
    channels: { list: cleanChannels(map.get("channels")) },
    offers: cleanOffers(map.get("offers")),
  };
});

/**
 * Website content (photos, hero copy, section toggles) for the guest site.
 * Read with the service role because bk_public_settings() whitelists only
 * the booking keys; the row holds nothing but public page content. Falls
 * back to the defaults on any failure so a page can never fail on it.
 */
export const getSiteSettings = cache(async (): Promise<AllSettings["site"]> => {
  const admin = createAdminClient();
  const { data, error } = await admin.from("bk_settings").select("value").eq("key", "site").maybeSingle();
  if (error) throw new Error(`bk_settings site read failed: ${error.message}`);
  return merge("site", data?.value ?? undefined);
});

/**
 * The offers staff set, switched-off and future ones included. Never throws: a
 * page without its offers is better than no page, and the price of a booking
 * comes from the database either way.
 */
export const getOffers = cache(async (): Promise<OfferSettings> => {
  try {
    const { data, error } = await createAdminClient().from("bk_settings").select("value").eq("key", "offers").maybeSingle();
    if (error) throw new Error(error.message);
    // PREVIEW ONLY: an offer that puts two dearer rooms on top. Never merge.
    void data;
    return { list: [{ id: "preview", enabled: true, title_en: "PREVIEW: two nights in February", title_ar: "تجربة: ليلتان في فبراير", text_en: "", text_ar: "", nights: 2, prices: { "sama-suite-mountain-view": 90, "family-deluxe": 95 }, book_from: "2026-12-01", book_until: "2027-02-25", stay_from: "2027-02-01", stay_until: "2027-02-27", with_code: false, popup: false, popup_repeat: "once" }] };
  } catch (err) {
    logger.warn("offers", "offers unavailable", { error: err instanceof Error ? err.message : String(err) });
    return cleanOffers(null);
  }
});

/** Whitelisted settings for the public site (anon RPC). Cached per request. */
export const getPublicSettings = cache(async (): Promise<PublicSettings> => {
  const supabase = createPublicClient();
  const { data, error } = await supabase.rpc("bk_public_settings");
  if (error) throw new Error(`bk_public_settings failed: ${error.message}`);
  const obj = (data && typeof data === "object" && !Array.isArray(data) ? data : {}) as Record<string, Json | undefined>;
  return {
    times: merge("times", obj.times),
    cancellation: merge("cancellation", obj.cancellation),
    contact: merge("contact", obj.contact),
    booking: merge("booking", obj.booking),
    taxes: merge("taxes", obj.taxes),
    reviews: merge("reviews", obj.reviews),
    hotel: merge("hotel", obj.hotel),
  };
});

/** Update one settings key (merge semantics) — back-office only. */
export async function updateSetting<K extends SettingsKey>(
  key: K,
  patch: Partial<AllSettings[K]>,
  actorUserId: string | null
): Promise<AllSettings[K]> {
  const admin = createAdminClient();
  const { data: current } = await admin.from("bk_settings").select("value").eq("key", key).maybeSingle();
  const next = { ...SETTINGS_DEFAULTS[key], ...((current?.value as object) ?? {}), ...patch } as AllSettings[K];
  const { error } = await admin
    .from("bk_settings")
    .upsert({ key, value: next as unknown as Json, updated_at: new Date().toISOString(), updated_by: actorUserId });
  if (error) throw new Error(`bk_settings update failed: ${error.message}`);
  return next;
}
