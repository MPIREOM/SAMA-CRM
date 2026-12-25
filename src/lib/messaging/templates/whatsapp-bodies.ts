// The EXACT Meta template bodies (confirmation, pre-arrival and post-stay are
// Utility; the check-in day guide and the one-month offer are Marketing;
// languages en + ar) as
// submitted in WhatsApp Manager — see docs/message-content.md. They are not
// sent (Meta holds the approved body); we keep them to render what the guest
// reads for the CRM inbox, the message log and the admin preview.
import type { Locale, MessageKind } from "../types";

/** Places the check-in day guide sends guests to (given by the owner, 22 Dec 2026). */
export const ACTIVITY_LINKS = {
  zipline: "https://www.apexzipline.com",
  coffee: "https://www.instagram.com/thepeak.oman",
  /** Trailhead of the W18b village walk, close to the hotel. */
  villages: "https://maps.app.goo.gl/6VdHMhSt5ygPsWBFA",
} as const;

export const DEFAULT_TEMPLATE_NAMES: Record<MessageKind, string> = {
  confirmation: "sama_booking_confirmation_v2",
  pre_arrival: "sama_pre_arrival_guide",
  check_in_day: "sama_check_in_day_v2",
  post_stay: "sama_post_stay_review",
  return_offer: "sama_return_offer_v2",
};

/** Number of {{n}} body parameters each template takes — contractual. */
export const TEMPLATE_PARAM_COUNT: Record<MessageKind, number> = {
  confirmation: 8,
  pre_arrival: 3,
  check_in_day: 1,
  post_stay: 4,
  return_offer: 2,
};

export const WHATSAPP_BODIES: Record<MessageKind, Record<Locale, string>> = {
  confirmation: {
    en: [
      "*Booking confirmed*",
      "",
      "Dear {{1}},",
      "Your stay at Sama Hotel, Jabal Al Akhdar is confirmed.",
      "",
      "*Stay details*",
      "Booking reference: *{{2}}*",
      "Room: {{3}}",
      "Check-in: {{4}}, from 2:00 PM",
      "Check-out: {{5}}, by 11:00 AM",
      "Nights: {{6}}",
      "",
      "*Payment*",
      "Total: *OMR {{7}}*",
      "You pay at the hotel. No payment is needed now.",
      "",
      "*Hotel location*",
      "{{8}}",
      "",
      "To change or cancel your booking, please reply to this message.",
    ].join("\n"),
    ar: [
      "*تأكيد الحجز*",
      "",
      "مرحباً {{1}}،",
      "تم تأكيد إقامتكم في فندق سما، الجبل الأخضر.",
      "",
      "*تفاصيل الإقامة*",
      "رقم الحجز: *{{2}}*",
      "الغرفة: {{3}}",
      "تسجيل الوصول: {{4}}، من الساعة 2:00 ظهراً",
      "تسجيل المغادرة: {{5}}، حتى الساعة 11:00 صباحاً",
      "عدد الليالي: {{6}}",
      "",
      "*الدفع*",
      "الإجمالي: *{{7}} ر.ع*",
      "يُدفع المبلغ في الفندق، ولا يلزم أي دفع الآن.",
      "",
      "*موقع الفندق*",
      "{{8}}",
      "",
      "لتعديل الحجز أو إلغائه، يُرجى الرد على هذه الرسالة.",
    ].join("\n"),
  },
  pre_arrival: {
    en: [
      "Hello {{1}}, we're looking forward to welcoming you on {{2}}! A few things before you set off:",
      "🚙 A 4WD is required — the checkpoint at Birkat Al Mouz doesn't allow 2WD cars up the mountain. No 4WD? Reply here and we'll help arrange a transfer.",
      "🧥 It's 10–15°C cooler than Muscat; bring warm layers.",
      "⛽ Fill up in Nizwa or Birkat Al Mouz before the climb.",
      "📍 Directions: {{3}}",
      "Check-in is from 2:00 PM. Running late? Just let us know.",
      "See you soon at Sama Hotel ☕",
    ].join("\n"),
    ar: [
      "أهلاً {{1}}، نتطلع لاستقبالكم يوم {{2}}! بعض الإرشادات قبل الانطلاق:",
      "🚙 يلزم وجود سيارة دفع رباعي — نقطة التفتيش في بركة الموز لا تسمح بصعود سيارات الدفع الثنائي. لا تملكون دفع رباعي؟ راسلونا هنا لترتيب خدمة النقل.",
      "🧥 الطقس أبرد من مسقط بحوالي 10–15 درجة، فأحضروا ملابس دافئة.",
      "⛽ عبّئوا الوقود في نزوى أو بركة الموز قبل الصعود.",
      "📍 الاتجاهات: {{3}}",
      "تسجيل الوصول من الساعة 2:00 ظهراً. في حال التأخر، يرجى إبلاغنا.",
      "نراكم قريباً في فندق سما ☕",
    ].join("\n"),
  },
  check_in_day: {
    en: [
      "Hello {{1}}, your stay at Sama Hotel starts today! Three things to enjoy during your visit:",
      `🚡 APEX Zipline, the second longest zipline in Oman, inside the hotel: ${ACTIVITY_LINKS.zipline}`,
      `☕ The Peak, our specialty coffee shop: ${ACTIVITY_LINKS.coffee}`,
      `🥾 A walk through the three villages. The trail starts close to the hotel: ${ACTIVITY_LINKS.villages}`,
      "Need anything during your stay? Just reply to this message.",
    ].join("\n"),
    ar: [
      "أهلاً {{1}}، تبدأ إقامتكم في فندق سما اليوم! ثلاث تجارب تستمتعون بها خلال زيارتكم:",
      `🚡 أبكس زيبلاين، ثاني أطول زيبلاين في عُمان، داخل الفندق: ${ACTIVITY_LINKS.zipline}`,
      `☕ ذا بيك، مقهانا للقهوة المختصة: ${ACTIVITY_LINKS.coffee}`,
      `🥾 المشي بين القرى الثلاث، ويبدأ المسار بالقرب من الفندق: ${ACTIVITY_LINKS.villages}`,
      "لأي طلب خلال إقامتكم، يُرجى الرد على هذه الرسالة.",
    ].join("\n"),
  },
  post_stay: {
    en: [
      "Thank you for staying with us, {{1}} 🌿 We hope the mountain air did you good during your stay from {{2}} to {{3}}.",
      "If you have a minute, a short review of your stay helps us a lot: {{4}}",
      "Is there anything we could have done better? Just reply to this message.",
    ].join("\n"),
    ar: [
      "شكراً لإقامتكم معنا {{1}} 🌿 نأمل أن تكونوا قد استمتعتم بأجواء الجبل خلال إقامتكم من {{2}} إلى {{3}}.",
      "إن سمح وقتكم، يسعدنا تقييمكم القصير لإقامتكم هنا: {{4}}",
      "هل كان بإمكاننا تقديم ما هو أفضل؟ يُرجى الرد على هذه الرسالة.",
    ].join("\n"),
  },
  return_offer: {
    en: [
      "Hello {{1}}, it's been a month since your stay at Sama Hotel, and we'd love to welcome you back 🌿",
      "Book your next stay at {{2}} with code SAMA10 and get 10% off your direct booking.",
    ].join("\n"),
    ar: [
      "مرحباً {{1}}، مرّ شهر على إقامتكم في فندق سما، ويسعدنا أن نستقبلكم من جديد 🌿",
      "احجزوا إقامتكم القادمة عبر {{2}} بالرمز SAMA10 واحصلوا على خصم 10٪ على حجزكم المباشر.",
    ].join("\n"),
  },
};

/**
 * The approved version each reworded template replaces. Guests keep getting it
 * until Meta approves the new one: when a send comes back "template not
 * approved", the dispatcher sends this one instead. The variables are the same.
 */
export const PREVIOUS_TEMPLATES: Partial<Record<MessageKind, { name: string; bodies: Record<Locale, string> }>> = {
  confirmation: {
    name: "sama_booking_confirmation",
    bodies: {
      en: [
        "Hello {{1}}, your stay at Sama Hotel, Jabal Al Akhdar is confirmed.",
        "Booking ref: {{2}}",
        "Room: {{3}}",
        "Check-in: {{4}} (from 2:00 PM)",
        "Check-out: {{5}} (by 11:00 AM)",
        "Nights: {{6}}",
        "Total: OMR {{7}} — payable at the hotel, no payment needed now.",
        "Hotel location: {{8}}",
        "To change or cancel your booking, reply to this message.",
      ].join("\n"),
      ar: [
        "عزيزي {{1}}، تم تأكيد حجزكم في فندق سما – الجبل الأخضر.",
        "رقم الحجز: {{2}}",
        "الغرفة: {{3}}",
        "تسجيل الوصول: {{4}} (من الساعة 2:00 ظهراً)",
        "تسجيل المغادرة: {{5}} (حتى الساعة 11:00 صباحاً)",
        "عدد الليالي: {{6}}",
        "الإجمالي: {{7}} ر.ع — يُدفع في الفندق، ولا يلزم أي دفع الآن.",
        "موقع الفندق: {{8}}",
        "لتعديل الحجز أو إلغائه، يُرجى الرد على هذه الرسالة.",
      ].join("\n"),
    },
  },
  check_in_day: {
    name: "sama_check_in_day",
    bodies: {
      en: [
        "Hello {{1}}, your stay at Sama Hotel starts today! Three things to enjoy during your visit:",
        `🚡 APEX Zipline, the second longest zipline in Oman, right next to the hotel: ${ACTIVITY_LINKS.zipline}`,
        `☕ The Peak, our specialty coffee shop: ${ACTIVITY_LINKS.coffee}`,
        `🥾 A walk through the three villages. The trail starts close to the hotel: ${ACTIVITY_LINKS.villages}`,
        "Need anything during your stay? Just reply to this message.",
        "Reply STOP to stop promotional messages.",
        ].join("\n"),
      ar: [
        "أهلاً {{1}}، تبدأ إقامتكم في فندق سما اليوم! ثلاث تجارب تستمتعون بها خلال زيارتكم:",
        `🚡 أبكس زيبلاين، ثاني أطول زيبلاين في عُمان، بجوار الفندق: ${ACTIVITY_LINKS.zipline}`,
        `☕ ذا بيك، مقهانا للقهوة المختصة: ${ACTIVITY_LINKS.coffee}`,
        `🥾 المشي بين القرى الثلاث، ويبدأ المسار بالقرب من الفندق: ${ACTIVITY_LINKS.villages}`,
        "لأي طلب خلال إقامتكم، يُرجى الرد على هذه الرسالة.",
        "لإيقاف الرسائل الترويجية أرسلوا: إيقاف",
        ].join("\n"),
    },
  },
  return_offer: {
    name: "sama_return_offer",
    bodies: {
      en: [
        "Hello {{1}}, it's been a month since your stay at Sama Hotel, and we'd love to welcome you back 🌿",
        "Use code SAMA10 for 10% off your next direct booking: {{2}}",
        "Reply STOP to stop promotional messages.",
        ].join("\n"),
      ar: [
        "مرحباً {{1}}، مرّ شهر على إقامتكم في فندق سما، ويسعدنا أن نستقبلكم من جديد 🌿",
        "استخدموا الرمز SAMA10 للحصول على خصم 10٪ على حجزكم المباشر القادم: {{2}}",
        "لإيقاف الرسائل الترويجية أرسلوا: إيقاف",
        ].join("\n"),
    },
  },
};

/** Template name to use for a kind. A saved name of a replaced version means the current one. */
export function templateNameFor(kind: MessageKind, saved?: string | null): string {
  const name = (saved ?? "").trim();
  return !name || name === PREVIOUS_TEMPLATES[kind]?.name ? DEFAULT_TEMPLATE_NAMES[kind] : name;
}

/** Meta rejects parameters with newlines/tabs or 4+ spaces — same collapse as sendWhatsAppTemplate. */
export function cleanParam(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Substitute {{n}} in a template body with the params (1-based). */
export function renderWhatsAppBody(kind: MessageKind, locale: Locale, params: string[]): string {
  return fill(WHATSAPP_BODIES[kind][locale], params);
}

/** The replaced version of a message, while the current one is the default template. */
export function previousVersion(kind: MessageKind, templateName: string, locale: Locale, params: string[]): { templateName: string; body: string } | undefined {
  const previous = PREVIOUS_TEMPLATES[kind];
  if (!previous || templateName !== DEFAULT_TEMPLATE_NAMES[kind]) return undefined;
  return { templateName: previous.name, body: fill(previous.bodies[locale], params) };
}

function fill(body: string, params: string[]): string {
  return body.replace(/\{\{(\d+)\}\}/g, (_m, n: string) => params[Number(n) - 1] ?? "");
}
