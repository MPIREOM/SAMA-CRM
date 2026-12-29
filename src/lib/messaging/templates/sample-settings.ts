// Settings used when no real settings are supplied (previews, unit tests).
// Mirrors SETTINGS_DEFAULTS in src/lib/bk/settings.ts — duplicated here so
// the template builders stay pure (settings.ts is server-only and reads the
// database). Callers with database access should pass `await getSettings()`.
import type { AllSettings } from "@/lib/bk/types";
import { SITE_DEFAULTS } from "@/lib/bk/site-content";
import { DEFAULT_CHANNELS } from "@/lib/booking-engine/channels";
import { DEFAULT_SCHEDULE } from "@/lib/booking-engine/dates";
import { DEFAULT_TAXES } from "@/lib/booking-engine/pricing";

export const SAMPLE_SETTINGS: AllSettings = {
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
  reviews: { google: "", tripadvisor: "", google_rating: 0, google_count: 0, google_checked: "", bookingcom_score: 0, bookingcom_count: 0, bookingcom_checked: "" },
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
  offers: { list: [] },
};
