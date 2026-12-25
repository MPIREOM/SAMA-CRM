// Booking confirmation — WhatsApp `sama_booking_confirmation_v2` (8 params) + full email.
import { bookingRounding, formatOmr, formatTotal } from "@/lib/booking-engine/pricing";
import type { BuiltMessage, Locale, TemplateContext } from "../types";
import type { Block } from "./email-shell";
import { renderGuestEmail } from "./guest-shell";
import {
  addonItemRows,
  mealRows,
  taxedAddonItemRows,
  bookingSummaryRows,
  contactsBlock,
  emailFooter,
  firstName,
  friendlyTime,
  guestName,
  hasTransferUp,
  hotelName,
  longDate,
  nightsOf,
  pick,
  roomName,
  roomNameWithBeds,
  transferUpLine,
} from "./shared";
import { cleanParam, previousVersion, renderWhatsAppBody, templateNameFor } from "./whatsapp-bodies";

/**
 * {{1}} name · {{2}} ref · {{3}} room · {{4}} check-in · {{5}} check-out ·
 * {{6}} nights · {{7}} total OMR (number only — the body carries "OMR"/"ر.ع") ·
 * {{8}} the hotel's Google Maps link (settings.contact.maps_link).
 */
export function confirmationParams(ctx: TemplateContext, locale: Locale): string[] {
  const b = ctx.booking;
  return [
    guestName(ctx),
    cleanParam(b.ref),
    // One plain line: "Deluxe Room, Mountain & Sunset View, Twin beds".
    roomNameWithBeds(ctx, locale).replace(/\s+[—·]\s+/g, pick(locale, { en: ", ", ar: "، " })),
    longDate(b.check_in, locale),
    longDate(b.check_out, locale),
    String(nightsOf(ctx)),
    formatTotal(b.total_omr),
    cleanParam(ctx.links.maps),
  ];
}

/** Itemised price table (room, discount, taxes, add-ons, total) — shared with the staff alert so both show the same numbers. */
export function itemisedRows(ctx: TemplateContext, locale: Locale): Extract<Block, { type: "items" }> {
  const b = ctx.booking;
  const t = ctx.settings.taxes;
  const rows: { label: string; value: string; total?: boolean; negative?: boolean }[] = [];
  rows.push({
    label: pick(locale, {
      en: `Room subtotal (${nightsOf(ctx)} ${nightsOf(ctx) === 1 ? "night" : "nights"})`,
      ar: `إجمالي الغرفة (${nightsOf(ctx)} ${nightsOf(ctx) === 1 ? "ليلة" : "ليالٍ"})`,
    }),
    value: `OMR ${formatOmr(b.room_subtotal_omr)}`,
  });
  if (b.discount_omr > 0) {
    const code = b.promo_code ? ` (${cleanParam(b.promo_code)})` : "";
    rows.push({
      label: pick(locale, { en: `Discount${code}`, ar: `الخصم${code}` }),
      value: `− OMR ${formatOmr(b.discount_omr)}`,
      negative: true,
    });
  }
  rows.push(...taxedAddonItemRows(ctx, locale));
  if (t.service_charge_enabled || b.service_charge_omr > 0) {
    rows.push({
      label: pick(locale, { en: `Service charge ${t.service_charge_pct} %`, ar: `رسوم الخدمة ${t.service_charge_pct}٪` }),
      value: `OMR ${formatOmr(b.service_charge_omr)}`,
    });
  }
  if (t.tourism_fee_enabled || b.tourism_fee_omr > 0) {
    rows.push({
      label: pick(locale, { en: `Tourism fee ${t.tourism_fee_pct} %`, ar: `رسوم السياحة ${t.tourism_fee_pct}٪` }),
      value: `OMR ${formatOmr(b.tourism_fee_omr)}`,
    });
  }
  if (t.vat_enabled || b.vat_omr > 0) {
    rows.push({
      label: pick(locale, { en: `VAT ${t.vat_pct} %`, ar: `ضريبة القيمة المضافة ${t.vat_pct}٪` }),
      value: `OMR ${formatOmr(b.vat_omr)}`,
    });
  }
  // Untaxed add-ons follow the tax lines with their own subtotal.
  rows.push(...addonItemRows(ctx, locale));
  // The total is a whole rial; this line keeps the table adding up to it.
  const rounding = bookingRounding(b);
  if (rounding !== 0) {
    rows.push({
      label: pick(locale, { en: "Rounding", ar: "التقريب" }),
      value: `${rounding < 0 ? "− " : ""}OMR ${formatOmr(Math.abs(rounding))}`,
    });
  }
  rows.push({
    label: pick(locale, { en: "Total", ar: "الإجمالي" }),
    value: `OMR ${formatTotal(b.total_omr)}`,
    total: true,
  });
  return { type: "items", rows };
}

export function confirmationSubject(ctx: TemplateContext, locale: Locale): string {
  return pick(locale, {
    en: `Booking confirmed — ${ctx.booking.ref} · Sama Hotel, Jabal Al Akhdar`,
    ar: `تم تأكيد حجزكم — ${ctx.booking.ref} · فندق سما، الجبل الأخضر`,
  });
}

export function buildConfirmation(ctx: TemplateContext, locale: Locale): BuiltMessage {
  const b = ctx.booking;
  const params = confirmationParams(ctx, locale);
  const templateName = templateNameFor("confirmation", ctx.settings.messaging.whatsapp_templates.confirmation);
  const days = ctx.settings.messaging.pre_arrival_days_before;
  const checkInTime = friendlyTime(ctx.settings.times.check_in, locale);

  const details = bookingSummaryRows(ctx, locale);
  details.push(...mealRows(ctx, locale));
  const transferUp = hasTransferUp(ctx);
  const pickup = transferUp ? ` ${transferUpLine(locale)}` : "";
  if (b.special_requests && b.special_requests.trim()) {
    details.push({
      label: pick(locale, { en: "Special requests", ar: "طلبات خاصة" }),
      value: cleanParam(b.special_requests),
    });
  }

  const blocks: Block[] = [
    {
      type: "heading",
      text: pick(locale, { en: `${firstName(ctx)}, we're expecting\u00a0you`, ar: `${firstName(ctx)}، نحن بانتظاركم` }),
      sub: pick(locale, {
        en: `Your stay at ${hotelName(ctx, locale)} is confirmed.\nThank you for booking direct.`,
        ar: `تم تأكيد إقامتكم في ${hotelName(ctx, locale)}.\nشكراً لحجزكم المباشر معنا.`,
      }),
    },
    { type: "details", rows: details },
    {
      ...itemisedRows(ctx, locale),
      note: pick(locale, {
        en: "**Pay at the hotel** on arrival, by cash or card. Nothing has been charged and no card details are needed.",
        ar: "**الدفع في الفندق** عند الوصول نقداً أو بالبطاقة. لم يتم خصم أي مبلغ ولا حاجة لبيانات البطاقة.",
      }),
    },
    {
      type: "buttons",
      buttons: [
        { label: pick(locale, { en: "Manage booking", ar: "إدارة الحجز" }), url: ctx.links.manage },
        { label: pick(locale, { en: "View booking", ar: "عرض الحجز" }), url: ctx.links.booking, secondary: true },
      ],
    },
    { type: "divider" },
    {
      type: "paragraph",
      text: pick(locale, {
        en: `**Before you travel:** We'll email you ${days} ${days === 1 ? "day" : "days"} before arrival with directions and mountain tips.${transferUp ? "" : " You need a 4WD for the climb."}${pickup} Check-in starts at ${checkInTime}. Please keep your booking reference handy.`,
        ar: `**قبل السفر:** سنرسل لكم بريداً إلكترونياً قبل الوصول بـ ${days} ${days === 1 ? "يوم" : "أيام"} بالاتجاهات وإرشادات الجبل.${transferUp ? "" : " يلزم سيارة دفع رباعي للصعود."}${pickup} تسجيل الوصول من الساعة ${checkInTime}. يرجى الاحتفاظ برقم الحجز.`,
      }),
    },
    {
      type: "paragraph",
      muted: true,
      text: pick(locale, {
        en: `**Cancellation:** ${ctx.settings.cancellation.policy_en}`,
        ar: `**سياسة الإلغاء:** ${ctx.settings.cancellation.policy_ar}`,
      }),
    },
    contactsBlock(ctx, locale),
  ];

  const email = renderGuestEmail({
    locale,
    title: confirmationSubject(ctx, locale),
    preheader: pick(locale, {
      en: `${b.ref} · ${roomName(ctx, locale)} · ${longDate(b.check_in, locale)} → ${longDate(b.check_out, locale)} · Pay at the hotel`,
      ar: `${b.ref} · ${roomName(ctx, locale)} · ${longDate(b.check_in, locale)} ← ${longDate(b.check_out, locale)} · الدفع في الفندق`,
    }),
    blocks,
    footer: emailFooter(ctx, locale),
  });

  return {
    whatsapp: {
      templateName,
      langCode: locale,
      params,
      body: renderWhatsAppBody("confirmation", locale, params),
      previous: previousVersion("confirmation", templateName, locale, params),
    },
    email: { subject: confirmationSubject(ctx, locale), html: email.html, text: email.text },
  };
}
