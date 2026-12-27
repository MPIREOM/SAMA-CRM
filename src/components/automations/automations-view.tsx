"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { CalendarCheck, CalendarClock, CalendarX, Clock, Eye, Gift, Info, Mail, MapPin, MessageCircle, SlidersHorizontal, Zap } from "lucide-react";
import { useLang } from "@/components/providers/lang-provider";
import { COMMON, type Lang, type Localized, type Strings } from "@/lib/i18n";
import type { MessagingSchedule } from "@/lib/booking-engine/dates";
import { CHECK_IN_DAY_LATEST } from "@/lib/messaging/decisions";
import type { Journey, JourneyChannel, JourneyKey } from "@/lib/messaging/journeys";
import { friendlyTime } from "@/lib/messaging/templates/shared";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

const STR = {
  subtitle: { en: "The messages your guests get by themselves", ar: "الرسائل التي تصل إلى ضيوفكم تلقائياً" },
  banner: {
    en: "This page shows what is really sent. Email and WhatsApp are switched on or off for all messages together, on Messaging. Days and times are set in Settings, and a new time counts for bookings made after the change. When a booking is cancelled, its messages that haven't gone out yet are stopped.",
    ar: "تعرض هذه الصفحة ما يُرسل فعلاً. يتم تشغيل البريد الإلكتروني وواتساب أو إيقافهما لجميع الرسائل معاً من صفحة الرسائل. أما الأيام والأوقات فتُحدَّد من الإعدادات، ويسري الوقت الجديد على الحجوزات التي تتم بعد تغييره. وعند إلغاء حجز تتوقف رسائله التي لم تُرسل بعد.",
  },
  openMessaging: { en: "On and off", ar: "التشغيل والإيقاف" },
  openTimes: { en: "Days and times", ar: "الأيام والأوقات" },
  seeText: { en: "See the text", ar: "عرض النص" },
  omanGcc: { en: "Oman + GCC", ar: "عُمان + الخليج" },
  agreedOnly: { en: "agreed to offers only", ar: "للموافقين على العروض فقط" },
  notConnected: { en: "not connected", ar: "غير متصل" },
} satisfies Strings;

const TITLES: Record<JourneyKey, Localized> = {
  confirmation: { en: "Booking confirmation", ar: "تأكيد الحجز" },
  pre_arrival: { en: "Arrival guide", ar: "دليل الوصول" },
  check_in_day: { en: "Check-in day guide", ar: "دليل يوم الوصول" },
  post_stay: { en: "Thank-you and review", ar: "رسالة الشكر والتقييم" },
  return_offer: { en: "One-month offer", ar: "عرض بعد شهر" },
  cancellation: { en: "Cancellation email", ar: "بريد إلغاء الحجز" },
};

const ICONS: Record<JourneyKey, ReactNode> = {
  confirmation: <Zap className="h-5 w-5" />,
  pre_arrival: <CalendarClock className="h-5 w-5" />,
  check_in_day: <MapPin className="h-5 w-5" />,
  post_stay: <CalendarCheck className="h-5 w-5" />,
  return_offer: <Gift className="h-5 w-5" />,
  cancellation: <CalendarX className="h-5 w-5" />,
};

function daysBeforeCheckIn(n: number, lang: Lang): string {
  if (lang === "en") return n === 0 ? "On the check-in day" : n === 1 ? "The day before check-in" : `${n} days before check-in`;
  return n === 0 ? "في يوم الوصول" : n === 1 ? "قبل الوصول بيوم" : n === 2 ? "قبل الوصول بيومين" : `قبل الوصول بـ ${n} ${n <= 10 ? "أيام" : "يوماً"}`;
}

function daysAfterCheckOut(n: number, lang: Lang): string {
  if (lang === "en") return n === 0 ? "On the check-out day" : n === 1 ? "The day after check-out" : `${n} days after check-out`;
  return n === 0 ? "في يوم المغادرة" : n === 1 ? "بعد المغادرة بيوم" : n === 2 ? "بعد المغادرة بيومين" : `بعد المغادرة بـ ${n} ${n <= 10 ? "أيام" : "يوماً"}`;
}

/** When it goes, from the live settings: bk_send_at in the database reads the same ones. */
function whenText(key: JourneyKey, s: MessagingSchedule, lang: Lang): string {
  const at = (time: string) => `${lang === "ar" ? "الساعة" : "at"} ${friendlyTime(time, lang)}`;
  const en = lang === "en";
  switch (key) {
    case "confirmation":
      return en ? "As soon as the booking is made" : "فور إتمام الحجز";
    case "pre_arrival":
      return en
        ? `${daysBeforeCheckIn(s.pre_arrival_days_before, lang)}, ${at(s.pre_arrival_time)}, or shortly after a later booking`
        : `${daysBeforeCheckIn(s.pre_arrival_days_before, lang)}، ${at(s.pre_arrival_time)}، أو بعد الحجز بقليل إذا تم بعد ذلك`;
    case "check_in_day":
      return en
        ? `On the check-in day, ${at(s.check_in_day_time)}, or about half an hour after a later booking that day (never after ${friendlyTime(CHECK_IN_DAY_LATEST, lang)})`
        : `في يوم الوصول، ${at(s.check_in_day_time)}، أو بعد نحو نصف ساعة من الحجز إذا تم بعد ذلك في اليوم نفسه (ولا تُرسل بعد ${at(CHECK_IN_DAY_LATEST)})`;
    case "post_stay":
      return `${daysAfterCheckOut(s.post_stay_days_after, lang)}${en ? "," : "،"} ${at(s.post_stay_time)}`;
    case "return_offer":
      return `${en ? "One month after check-out," : "بعد المغادرة بشهر،"} ${at(s.return_offer_time)}`;
    case "cancellation":
      return en ? "As soon as the guest cancels on the website" : "فور إلغاء الضيف حجزه من الموقع";
  }
}

/** Who gets it: shouldSkip, CHANNEL_GUEST_KINDS and bk_guest_stay_after, in words. */
const WHO: Record<JourneyKey, Localized> = {
  confirmation: {
    en: "Guests who book on the website or with your team. Guests added from Booking.com and the like don't get it, because that site confirms their booking.",
    ar: "الضيوف الذين يحجزون من الموقع أو عن طريق فريقكم. ولا تصل إلى الضيوف المضافين من Booking.com ونحوه، لأن ذلك الموقع يؤكد لهم الحجز.",
  },
  pre_arrival: {
    en: "Every guest with a booking. Guests added from Booking.com and the like get it on WhatsApp only.",
    ar: "كل ضيف لديه حجز. أما الضيوف المضافون من Booking.com ونحوه فتصلهم عبر واتساب فقط.",
  },
  check_in_day: {
    en: "Guests with a booking who agreed to offers and have an Oman or GCC number.",
    ar: "الضيوف الذين لديهم حجز ووافقوا على العروض ورقمهم من عُمان أو دول الخليج.",
  },
  post_stay: {
    en: "On WhatsApp, every guest with a booking, and guests from Upload guests who have a number. The email has the SAMA10 offer in it, so only guests who agreed to offers get it.",
    ar: "عبر واتساب: كل ضيف لديه حجز، وضيوف صفحة «رفع الضيوف» الذين لديهم رقم. أما البريد الإلكتروني ففيه عرض SAMA10، لذلك يصل فقط إلى من وافقوا على العروض.",
  },
  return_offer: {
    en: "Guests who agreed to offers and have an Oman or GCC number, including those from Upload guests.",
    ar: "الضيوف الذين وافقوا على العروض ورقمهم من عُمان أو دول الخليج، ومنهم ضيوف صفحة «رفع الضيوف».",
  },
  cancellation: {
    en: "The guest who cancelled, if they gave an email. When your team cancels a booking, no email goes out.",
    ar: "الضيف الذي ألغى حجزه إذا كان قد سجّل بريده الإلكتروني. وعندما يلغي فريقكم حجزاً لا يُرسل أي بريد.",
  },
};

const LINK =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-maroon-200 bg-white font-semibold text-maroon-800 transition-colors hover:bg-maroon-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-maroon-300 focus-visible:ring-offset-1";

function ChannelBadge({ c, sayAgreed }: { c: JourneyChannel; sayAgreed: boolean }) {
  const { lang } = useLang();
  const Icon = c.channel === "email" ? Mail : MessageCircle;
  const parts = [c.channel === "email" ? COMMON.emailChannel[lang] : COMMON.whatsapp[lang]];
  if (sayAgreed && c.marketing) parts.push(STR.agreedOnly[lang]);
  if (c.state !== "on") parts.push(c.state === "off" ? COMMON.off[lang] : STR.notConnected[lang]);
  return (
    <Badge variant={c.state === "on" ? "outline" : "red"}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      {parts.join(" · ")}
    </Badge>
  );
}

function JourneyCard({ journey, schedule }: { journey: Journey; schedule: MessagingSchedule }) {
  const { lang } = useLang();
  const { key, channels, on } = journey;
  const allMarketing = channels.every((c) => c.marketing);
  return (
    <Card data-testid={`journey-${key}`}>
      <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 shrink-0 rounded-full bg-maroon-50 p-2.5 text-maroon-500" aria-hidden="true">
            {ICONS[key]}
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-maroon-900">{TITLES[key][lang]}</h2>
            <p className="mt-0.5 text-sm font-semibold text-maroon-600">{whenText(key, schedule, lang)}</p>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-maroon-500">{WHO[key][lang]}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge variant={allMarketing ? "gold" : "green"}>{allMarketing ? COMMON.marketing[lang] : COMMON.utility[lang]}</Badge>
              {allMarketing && <Badge variant="maroon">{STR.omanGcc[lang]}</Badge>}
              {channels.map((c) => (
                <ChannelBadge key={c.channel} c={c} sayAgreed={!allMarketing} />
              ))}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-row items-center gap-3 sm:flex-col sm:items-end">
          <Badge variant={on ? "green" : "red"}>
            <span className={on ? "h-1.5 w-1.5 rounded-full bg-jabal-600" : "h-1.5 w-1.5 rounded-full bg-crimson-600"} aria-hidden="true" />
            {on ? COMMON.on[lang] : COMMON.off[lang]}
          </Badge>
          {key !== "cancellation" && (
            <Link href={`/messaging?preview=${key}#previews`} className={`${LINK} h-8 px-3 text-xs`} aria-label={`${STR.seeText[lang]}: ${TITLES[key][lang]}`}>
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              {STR.seeText[lang]}
            </Link>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** Read-only on purpose: the only real switches are per channel, on /messaging. */
export function AutomationsView({ journeys, schedule }: { journeys: Journey[]; schedule: MessagingSchedule }) {
  const { lang } = useLang();
  return (
    <div>
      <PageHeader
        title={COMMON.automations[lang]}
        subtitle={STR.subtitle[lang]}
        actions={
          <>
            <Link href="/settings" className={`${LINK} h-10 px-4 text-sm`}>
              <Clock className="h-4 w-4" aria-hidden="true" />
              {STR.openTimes[lang]}
            </Link>
            <Link href="/messaging" className={`${LINK} h-10 px-4 text-sm`}>
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              {STR.openMessaging[lang]}
            </Link>
          </>
        }
      />
      <div className="mb-6 flex items-start gap-3 rounded-xl border border-gold-600 bg-gold-50 px-4 py-3">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-gold-700" aria-hidden="true" />
        <p className="text-sm leading-relaxed text-gold-900">{STR.banner[lang]}</p>
      </div>
      <div className="space-y-4">
        {journeys.map((j) => (
          <JourneyCard key={j.key} journey={j} schedule={schedule} />
        ))}
      </div>
    </div>
  );
}
