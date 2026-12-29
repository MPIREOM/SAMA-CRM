// Typed views of the jsonb rows in bk_settings (seeded in migration 0006).
import type { BookingChannel } from "@/lib/booking-engine/channels";
import type { OfferHit, OfferSettings } from "@/lib/booking-engine/offers";
import type { TaxSettings } from "@/lib/booking-engine/pricing";
import type { MessagingSchedule } from "@/lib/booking-engine/dates";
import type { Json } from "@/lib/database.types";
import type { SiteSettings } from "./site-content";

export interface TimesSettings {
  check_in: string; // "14:00"
  check_out: string; // "11:00"
}

export interface CancellationSettings {
  hours_before: number;
  policy_en: string;
  policy_ar: string;
}

export interface ContactSettings {
  phone: string; // E.164
  whatsapp: string; // E.164
  email: string;
  maps_link: string;
  address_en: string;
  address_ar: string;
  instagram: string;
  website: string;
}

export interface HotelSettings {
  name_en: string;
  name_ar: string;
  altitude_m: number;
  drive_from_muscat_h: number;
  units: number;
  legal_name: string;
  star_rating: number;
}

export interface ReviewSettings {
  google: string;
  tripadvisor: string;
  /** The hotel's rating on Google (0 to 5; 0 = none) and how many reviews it rests on. */
  google_rating: number;
  google_count: number;
  /** The day the two figures were read, YYYY-MM-DD (see google-rating.ts). */
  google_checked: string;
  /** The hotel's score on Booking.com (0 to 10; 0 = none), its reviews and the day both were read. */
  bookingcom_score: number;
  bookingcom_count: number;
  bookingcom_checked: string;
}

export interface BookingSettings {
  max_nights: number;
  max_advance_days: number;
  weekend_days: number[];
  extra_bed_omr: number;
  child_free_under: number;
  rate_limit_per_min: number;
  /** Rooms one website booking may hold; missing in settings saved before migration 0021 (then 5). */
  max_rooms?: number;
}

export interface MessagingSettings extends MessagingSchedule {
  email_enabled: boolean;
  whatsapp_enabled: boolean;
  test_phone: string;
  test_email: string;
  whatsapp_templates: {
    confirmation: string;
    pre_arrival: string;
    post_stay: string;
    /** Missing in settings saved before migration 0017 — the default name is used then. */
    check_in_day?: string;
    return_offer?: string;
  };
  /** Meta WhatsApp Business Account id — fallback when WHATSAPP_BUSINESS_ACCOUNT_ID is unset and discovery fails. */
  whatsapp_business_account_id: string;
  /** Meta app id — needed for media uploads (template headers); fallback when WHATSAPP_APP_ID is unset. */
  whatsapp_app_id: string;
  /** Email the reservations desk every time a booking is made (website or staff). */
  notify_new_booking: boolean;
  /** Where the new-booking alert goes — one address, or several separated by commas. */
  notify_email: string;
}

export interface PromoCode {
  code: string;
  percent: number;
  valid_until: string | null;
  enabled: boolean;
  note?: string;
}

export interface PromoSettings {
  codes: PromoCode[];
}

export interface CronSettings {
  secret: string;
  dispatch_url: string;
}

/** The WhatsApp assistant (AI replies to guests) — see src/lib/bot. */
export interface BotSettings {
  /** Master switch. Off = guests are answered by staff only, as before. */
  enabled: boolean;
  /** When not empty, the assistant answers ONLY these numbers (comma-separated) — for trying it before guests see it. */
  only_phones: string;
  /** Extra facts the assistant may use (restaurant hours, pool, pets, road…), in any language. */
  extra_knowledge: string;
  /** Hours the assistant stays quiet on a conversation after staff reply there or after it hands over. */
  pause_hours: number;
  /** Most replies the assistant sends one guest in 24 hours; after that it hands over. */
  max_replies_per_day: number;
}

export interface AllSettings {
  taxes: TaxSettings;
  times: TimesSettings;
  cancellation: CancellationSettings;
  contact: ContactSettings;
  hotel: HotelSettings;
  reviews: ReviewSettings;
  booking: BookingSettings;
  messaging: MessagingSettings;
  promo: PromoSettings;
  cron: CronSettings;
  bot: BotSettings;
  /** Website photos, hero copy and section toggles (see site-content.ts). */
  site: SiteSettings;
  /** Booking channels and their price rules (see booking-engine/channels.ts). */
  channels: { list: BookingChannel[] };
  /** Offers staff set on /offers (see booking-engine/offers.ts). */
  offers: OfferSettings;
}

export type SettingsKey = keyof AllSettings;

/** Keys exposed to the public site via bk_public_settings(). */
export type PublicSettings = Pick<
  AllSettings,
  "times" | "cancellation" | "contact" | "booking" | "taxes" | "reviews" | "hotel"
>;

/** One priced add-on line inside a quote (from bk_quote). */
export interface QuoteAddonLine {
  addon_id: string;
  slug: string;
  kind: "activity" | "transfer" | "meal" | "other";
  name_en: string;
  name_ar: string;
  unit: "per_person" | "per_car" | "per_booking" | "per_night";
  quantity: number;
  unit_price: number;
  total: number;
  taxable: boolean;
  note: string | null;
}

/** What the caller sends to bk_quote / bk_create_booking for add-ons. */
export interface AddonSelection {
  addon_id?: string;
  slug?: string;
  quantity: number;
  note?: string | null;
}

/** Shape returned by the bk_quote() RPC. */
export interface QuoteResult {
  room_type_id: string;
  slug: string;
  check_in: string;
  check_out: string;
  nights: number;
  adults: number;
  children: number;
  nightly: { date: string; rate: number }[];
  room_subtotal: number;
  promo_code: string | null;
  /** The code exists and is in date … */
  promo_valid: boolean;
  /** … and took something off: false when an offer that does not go with codes is the better price. */
  promo_applied: boolean;
  /** The offer in this price, or null. */
  offer: OfferHit | null;
  discount_pct: number;
  discount: number;
  addons: QuoteAddonLine[];
  addons_total: number;
  service_charge: number;
  tourism_fee: number;
  municipality_fee: number;
  vat: number;
  /** Whole-rial rounding of the total; worked out in getQuote, not sent by bk_quote. */
  rounding?: number;
  total: number;
  taxes: TaxSettings;
  /** Rooms physically free (what staff can sell). */
  available_count: number;
  /** Rooms the website may still sell: available_count capped by the type's online limit. */
  web_available_count: number;
  min_stay: number;
  fits_capacity: boolean;
}

/** One row of bk_availability(). */
export interface AvailabilityRow {
  room_type_id: string;
  slug: string;
  available_count: number;
  nightly: { date: string; rate: number }[];
  room_subtotal: number;
  min_stay: number;
  min_stay_ok: boolean;
  fits_capacity: boolean;
}

export type JsonObject = { [key: string]: Json | undefined };
