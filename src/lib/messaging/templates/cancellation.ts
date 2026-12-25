// The guest's email after they cancel on the manage page. Email only: it has
// no WhatsApp template, so it is not one of the scheduled message kinds.
// Pure, like the other templates.
import { appOrigin } from "@/lib/app-url";
import { hoursUntilCheckIn } from "@/lib/booking-engine/dates";
import { cancelledTogether, groupRef, isLiveRoom, moneyOf, roomsOf, sumMoney } from "@/lib/booking-engine/groups";
import { formatTotal } from "@/lib/booking-engine/pricing";
import type { EmailMessage, Locale, TemplateContext } from "../types";
import type { Block } from "./email-shell";
import { renderGuestEmail } from "./guest-shell";
import {
  addonLineLabel,
  addonLines,
  contactsBlock,
  emailFooter,
  firstName,
  fullDate,
  hotelName,
  longDate,
  nightsLabel,
  nightsOf,
  pick,
  roomRows,
  roomsLabel,
  typeName,
} from "./shared";

/** The hotel-time calendar day of an instant ("2026-12-22"). */
function muscatDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Muscat", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/**
 * Cancelled inside the free period of the hotel's saved policy? Judged by the
 * moment of the cancellation, with the same rule as the manage page.
 */
export function cancelledInFreePeriod(ctx: TemplateContext): boolean {
  const { booking, settings } = ctx;
  if (!booking.cancelled_at) return false;
  return hoursUntilCheckIn(booking.check_in, settings.times.check_in, new Date(booking.cancelled_at)) >= settings.cancellation.hours_before;
}

/** Which rooms this cancellation is about, and which of the same booking stay. */
export function cancelledAndKept(ctx: TemplateContext): { gone: TemplateContext["booking"][]; kept: TemplateContext["booking"][] } {
  return { gone: cancelledTogether(ctx.booking), kept: roomsOf(ctx.booking).filter(isLiveRoom) };
}

export function cancellationSubject(ctx: TemplateContext, locale: Locale): string {
  const { gone, kept } = cancelledAndKept(ctx);
  const ref = groupRef(ctx.booking);
  if (kept.length > 0) {
    return pick(locale, {
      en: `${roomsLabel(gone.length, "en")} cancelled — ${ref} · Sama Hotel, Jabal Al Akhdar`,
      ar: `تم إلغاء ${roomsLabel(gone.length, "ar")} من حجزكم — ${ref} · فندق سما، الجبل الأخضر`,
    });
  }
  return pick(locale, {
    en: `Booking cancelled — ${ref} · Sama Hotel, Jabal Al Akhdar`,
    ar: `تم إلغاء حجزكم — ${ref} · فندق سما، الجبل الأخضر`,
  });
}

export function buildCancellation(ctx: TemplateContext, locale: Locale): EmailMessage {
  const b = ctx.booking;
  const policy = ctx.settings.cancellation;
  // Cancelling the booking has already cancelled its add-ons, so list those.
  const { gone, kept } = cancelledAndKept(ctx);
  const addons = addonLines(gone, (a) => a.status === "cancelled");
  const ref = groupRef(b);
  const goneName = (l: Locale) => (gone.length > 1 ? roomsLabel(gone.length, l) : typeName(gone[0], l));
  const subject = cancellationSubject(ctx, locale);

  const blocks: Block[] = [
    {
      type: "heading",
      text:
        kept.length > 0
          ? pick(locale, { en: gone.length > 1 ? "Your rooms are cancelled" : "Your room is cancelled", ar: gone.length > 1 ? "تم إلغاء الغرف" : "تم إلغاء الغرفة" })
          : pick(locale, { en: "Your booking is cancelled", ar: "تم إلغاء حجزكم" }),
      sub:
        kept.length > 0
          ? pick(locale, {
              en: `${firstName(ctx)}, we cancelled ${gone.length > 1 ? roomsLabel(gone.length, "en") : "this room"}, as requested online.\nThe rest of your booking stays as it is.`,
              ar: `${firstName(ctx)}، ألغينا ${gone.length > 1 ? roomsLabel(gone.length, "ar") : "هذه الغرفة"} حسب طلبكم عبر الموقع.\nوبقية حجزكم كما هي.`,
            })
          : pick(locale, {
              en: `${firstName(ctx)}, your stay at ${hotelName(ctx, "en")} is cancelled, as requested online.\nWe hope to welcome you another time.`,
              ar: `${firstName(ctx)}، تم إلغاء إقامتكم في ${hotelName(ctx, "ar")} حسب الطلب عبر الموقع.\nنأمل أن نستقبلكم في مناسبة أخرى.`,
            }),
    },
    {
      type: "details",
      rows: [
        {
          label: pick(locale, { en: "Status", ar: "الحالة" }),
          value: pick(locale, { en: "Cancelled", ar: "ملغى" }),
          ...(b.cancelled_at ? { sub: pick(locale, { en: `on ${fullDate(muscatDay(b.cancelled_at), "en")}`, ar: fullDate(muscatDay(b.cancelled_at), "ar") }) } : {}),
        },
        { label: pick(locale, { en: "Reference", ar: "رقم الحجز" }), value: ref, ltr: true },
        { label: pick(locale, { en: "Check-in", ar: "تسجيل الوصول" }), value: fullDate(b.check_in, locale) },
        { label: pick(locale, { en: "Check-out", ar: "تسجيل المغادرة" }), value: fullDate(b.check_out, locale), sub: nightsLabel(nightsOf(ctx), locale) },
        ...cancelledRoomRows(gone, b, locale),
        ...(addons.length > 0
          ? [
              {
                label: pick(locale, { en: "Extras", ar: "الإضافات" }),
                value: addons.map((a) => addonLineLabel(a, locale, false)).join(pick(locale, { en: ", ", ar: "، " })),
                sub: pick(locale, { en: "cancelled too", ar: "أُلغيت أيضاً" }),
              },
            ]
          : []),
      ],
    },
    ...(kept.length > 0
      ? ([
          { type: "paragraph", text: pick(locale, { en: "**Still booked for you**", ar: "**لا يزال محجوزاً لكم**" }) },
          {
            type: "details",
            rows: [
              ...roomRows(kept, b, locale).map((r, i) => ({ ...r, label: `${pick(locale, { en: "Room", ar: "الغرفة" })} ${Number(kept[i].group_no ?? 1)}` })),
              {
                label: pick(locale, { en: "New total", ar: "الإجمالي الجديد" }),
                value: `OMR ${formatTotal(sumMoney(kept.map(moneyOf)).total)}`,
                sub: pick(locale, { en: "paid at the hotel", ar: "يُدفع في الفندق" }),
              },
            ],
          },
        ] satisfies Block[])
      : []),
    // Website bookings only: group bookings, made by the desk, follow their own terms.
    b.source === "website" && cancelledInFreePeriod(ctx)
      ? {
          type: "paragraph",
          text: pick(locale, {
            en: `**No cancellation fee:** ${kept.length > 0 ? (gone.length > 1 ? "These rooms were" : "This room was") : "This booking was"} cancelled at least ${policy.hours_before} hours before check-in, so free cancellation applies.`,
            ar: `**لا توجد رسوم إلغاء:** ${kept.length > 0 ? "تم الإلغاء" : "أُلغي هذا الحجز"} قبل موعد تسجيل الوصول بـ ${policy.hours_before} ساعة على الأقل، لذلك ينطبق عليه الإلغاء المجاني.`,
          }),
        }
      : {
          type: "paragraph",
          muted: true,
          text: pick(locale, { en: `**Cancellation policy:** ${policy.policy_en}`, ar: `**سياسة الإلغاء:** ${policy.policy_ar}` }),
        },
    {
      type: "paragraph",
      text: pick(locale, {
        en: "**Didn't ask for this?** Please contact us as soon as you can. The room is open for other guests to book.",
        ar: "**لم تطلبوا الإلغاء؟** يرجى التواصل معنا في أقرب وقت، فالغرفة أصبحت متاحة للحجز من جديد.",
      }),
    },
    { type: "divider" },
    {
      type: "buttons",
      buttons: [
        kept.length > 0
          ? { label: pick(locale, { en: "Manage booking", ar: "إدارة الحجز" }), url: ctx.links.manage }
          : { label: pick(locale, { en: "Book another stay", ar: "احجزوا إقامة أخرى" }), url: `${appOrigin()}/${locale}/rooms` },
        { label: pick(locale, { en: "Message us on WhatsApp", ar: "راسلونا عبر واتساب" }), url: ctx.links.whatsapp, secondary: true },
      ],
    },
    contactsBlock(ctx, locale),
  ];

  const email = renderGuestEmail({
    locale,
    title: subject,
    preheader: pick(locale, {
      en: `${ref} · ${goneName("en")} · ${longDate(b.check_in, "en")} → ${longDate(b.check_out, "en")} · Cancelled`,
      ar: `${ref} · ${goneName("ar")} · ${longDate(b.check_in, "ar")} ← ${longDate(b.check_out, "ar")} · ملغى`,
    }),
    blocks,
    footer: emailFooter(ctx, locale),
  });
  return { subject, html: email.html, text: email.text };
}

/** One room: its name and view, as before. Several: one row each, with who was to sleep there. */
function cancelledRoomRows(gone: TemplateContext["booking"][], b: TemplateContext["booking"], locale: Locale): { label: string; value: string; sub?: string }[] {
  if (gone.length > 1) return roomRows(gone, b, locale);
  const [room, ...view] = typeName(gone[0], locale).split(" — ");
  return [{ label: pick(locale, { en: "Room", ar: "الغرفة" }), value: room, ...(view.length > 0 ? { sub: view.join(" — ") } : {}) }];
}
