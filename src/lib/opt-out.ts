// Did the guest ask to stop receiving offers? Pure module, unit-tested.
//
// Our marketing messages carry no "reply STOP" line, so guests ask in their own
// words. Two ways in: a short message with a stop word ("Stop.", "إيقاف"), or a
// clear sentence of any length ("please don't send me offers", "لا أريد رسائل").
// Anything subtler is left to the assistant, which has a stop_offers tool.

const SHORT_MESSAGE_WORDS = 5;

const STOP_WORDS = new Set(["stop", "unsubscribe", "ايقاف", "توقف", "توقفو", "توقفوا", "اوقف", "اوقفو", "اوقفوا", "وقف", "وقفو", "وقفوا"]);
/** Also what a guest writes about a booking — our own confirmation says "to cancel, reply here". */
const CANCEL_WORDS = new Set(["cancel", "الغاء"]);
const ABOUT_A_BOOKING = /\b(book|booked|booking|bookings|reservation|reservations|room|rooms|stay|trip|sama 26|sama 27)\b|حجز|حجوزات|غرف|اقام|ليل/;

const EN_MESSAGES = "(messages?|msgs?|texts?|offers?|ads?|adverts?|advertising|advertisements?|promos?|promotions?|promotional|marketing|spam|campaigns?|newsletters?)";
const AR_MESSAGES = "(رسايل|رساله|الرسايل|رسايلكم|عروض|العروض|عروضكم|اعلانات|الاعلانات|اعلاناتكم|دعايات|الدعايات|دعايه|الدعايه|ترويج|الترويجيه|التسويقيه|الاشتراك|اشتراك|اشتراكي)";
// Only small words may stand between: "no more rooms? any offers?" asks for offers.
const EN_GAP = "(?: (?:sending|getting|receiving|to|get|receive|me|us|any|all|these|those|this|the|your|such|more|of|with|daily|hotel|whatsapp|promotional|marketing))*";
const AR_GAP = "(?: (?:ارسال|استلام|استقبال|تلقي|هذه|هذي|هاي|اي|كل|جميع|من|المزيد|مزيد|لي|لنا|عني|علي))*";

const SENTENCES: RegExp[] = [
  /\b(unsubscribe|opt out|opt me out|take me off|remove me|remove my number|delete my number)\b/,
  /\bstop (sending|messaging|texting|contacting|spamming|whatsapping)\b/,
  /\b(do not|dont|don t) (message|text|contact|spam) me\b/,
  new RegExp(`\\b(stop|no more|do not send|dont send|don t send|do not want|dont want|don t want|not interested in)${EN_GAP} ${EN_MESSAGES}\\b`),
  new RegExp(`(^| )(اوقف|اوقفو|اوقفوا|وقف|وقفو|وقفوا|ايقاف|الغاء|الغو|الغوا|كفايه)${AR_GAP} ${AR_MESSAGES}( |$)`),
  new RegExp(`(^| )(لا|ما|مو|مش) (اريد|نريد|ابي|ابغي|ابغا|احتاج|اود|ارغب)${AR_GAP} ${AR_MESSAGES}( |$)`),
  /(^| )لا ترسل\S*( لي| لنا| علي)?( \S+){0,2}?( (رسايل|عروض|اعلانات|شي|شيء|اي شي|مره|بعد)|$)/,
  /(^| )(احذف|احذفو|احذفوا|امسح|امسحو|امسحوا|ازيلو|ازيلوا|شيل|شيلو|شيلوا) (رقمي|اسمي)( |$)/,
];

export function normalizeMessage(body: string): string {
  return body
    .toLowerCase()
    .replace(/[\u064b-\u0652\u0640]/g, "") // Arabic vowel marks and stretching
    .replace(/[أإآ]/g, "ا") // unify alef/hamza forms (إلغاء -> الغاء)
    .replace(/ى|ئ/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[.,!?؟،؛;:'’"«»()[\]_\-*]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface OptOut {
  /** Take the guest off offers. */
  optOut: boolean;
  /** Nothing but the request: no reply needed. A longer message may hold a question too. */
  only: boolean;
}

export function readOptOut(body: string): OptOut {
  const text = normalizeMessage(body);
  if (!text) return { optOut: false, only: false };
  const words = text.split(" ");
  const short = words.length <= SHORT_MESSAGE_WORDS;
  const optOut =
    SENTENCES.some((re) => re.test(text)) ||
    (short && words.some((w) => STOP_WORDS.has(w))) ||
    (short && words.some((w) => CANCEL_WORDS.has(w)) && !ABOUT_A_BOOKING.test(text));
  return { optOut, only: optOut && short };
}
