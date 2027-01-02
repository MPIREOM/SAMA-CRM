"use client";

import Image from "next/image";
import { useCallback, useEffect, useId, useRef, useState, useTransition, type CSSProperties, type FormEvent } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { useTranslations } from "next-intl";
import { ArrowRight, ChevronDown, Plus, X } from "lucide-react";
import { Link, type Locale } from "@/i18n/routing";
import { COUNTRY_CODES, countriesFor } from "@/lib/phone";
import type { BedType } from "@/lib/booking-engine/beds";
import { formatLongDate } from "@/lib/booking-engine/dates";
import { encodePicks, sumMoney, type RoomPick } from "@/lib/booking-engine/groups";
import { discountName } from "@/lib/booking-engine/offers";
import { formatTotal, nightsBetween, type TaxSettings } from "@/lib/booking-engine/pricing";
import type { QuoteResult } from "@/lib/bk/types";
import { cn } from "@/lib/utils";
import type { CreateBookingState, QuoteState } from "@/app/[locale]/(guest)/book/[slug]/actions";
import { TRANSFER_DOWN_SLUG, TRANSFER_UP_SLUG, TRANSFER_WAY_NAMES, joinTransfers } from "@/lib/booking-engine/transfers";
import { AddonPicker, countsChoice, quantityIn, type AddonChoice, type AddonSelectionMap } from "./addon-picker";
import { PriceSummary, type PriceLines } from "./price-summary";
import { useTryAgain } from "./use-try-again";
import { trackEvent } from "./analytics-tracker";
import { reportFormOpened } from "./meta-tracking";
import { loadBookingDraft, saveBookingDraft, takeOutOfDraft } from "./booking-draft";
import { formatRate, groupAddonLines, n, waLink, type LocalizedAddon, type LocalizedRoom } from "./lib";
import { ADDON_NOTE_MAX, bookingFormHref, fieldErrors, guestDetailsSchema, searchParamsFor, splitPhone, type AddonSelectionInput } from "./schemas";

// The whole booking on one screen (owner, 25 Dec 2026): name, WhatsApp number
// and bed, with everything optional folded under them. The dates and the total
// stay in view: in the card on top and the bar pinned to the foot of a phone,
// in the sticky aside on a computer. What a guest typed survives a reload and
// a look at another room (booking-draft.ts). Several rooms share the form: one
// guest, one total, a bed layout for each room that offers one.

/** One room of the booking with its own guests. */
export interface RoomStay {
  room: LocalizedRoom;
  adults: number;
  children: number;
  /** The price of the room alone. */
  quote: QuoteResult;
}

export interface BookingFlowProps {
  locale: Locale;
  checkin: string;
  checkout: string;
  rooms: RoomStay[];
  /** Rooms one booking may hold (Settings); 1 = no "add another room". */
  maxRooms: number;
  taxes: TaxSettings;
  times: { check_in: string; check_out: string };
  cancellationPolicy: string;
  maxAdvanceDays: number;
  whatsapp: string;
  /** Active add-ons (meals, APEX Zipline, transfers); empty when the catalogue is unavailable. */
  addons: LocalizedAddon[];
  actions: {
    getQuotes: (input: unknown) => Promise<QuoteState>;
    createBooking: (prev: CreateBookingState, formData: FormData) => Promise<CreateBookingState>;
  };
}

/** Debounce for re-quoting after a stepper click; the DB is the final authority anyway. */
const QUOTE_DEBOUNCE_MS = 350;

export interface FormValues {
  fullName: string;
  email: string;
  countryCode: string;
  phone: string;
  preferredLang: "en" | "ar";
  /** Chosen bed layout per room; "" until the guest picks one (only for rooms that offer a choice). */
  beds: (BedType | "")[];
  specialRequests: string;
  promoCode: string;
}

const INITIAL_STATE: CreateBookingState = { error: null };
/** Top to bottom as on the page: the first one with a problem gets the focus. */
const FIELD_ORDER = ["fullName", "phone", "bed.", "email", "specialRequests", "promoCode", "consent"] as const;
const MORE_FIELDS = ["email", "specialRequests", "promoCode"];

export function BookingFlow({ locale, checkin, checkout, rooms, maxRooms, taxes, times, cancellationPolicy, maxAdvanceDays, whatsapp, addons, actions }: BookingFlowProps) {
  const t = useTranslations("booking");
  const ts = useTranslations("search");
  const ta = useTranslations("addons");
  const tc = useTranslations("common");
  const uid = useId();
  const nights = nightsBetween(checkin, checkout);
  const [first] = rooms;
  const several = rooms.length > 1;
  const picks: RoomPick[] = rooms.map((r) => ({ slug: r.room.slug, adults: r.adults, children: r.children }));
  /** Which rooms this form is about; the draft and the quotes follow it. */
  const roomsKey = encodePicks(picks);

  const [details, setDetails] = useState<FormValues>({
    fullName: "",
    email: "",
    countryCode: "+968",
    phone: "",
    preferredLang: locale,
    beds: rooms.map(() => ""),
    specialRequests: "",
    promoCode: "",
  });
  /** The code the price was asked for; it follows the field when the guest leaves it or presses Apply. */
  const [promo, setPromo] = useState("");
  const [addonSel, setAddonSel] = useState<AddonSelectionMap>({});
  const [addonErrors, setAddonErrors] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [extrasOpen, setExtrasOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [restored, setRestored] = useState(false);
  const [quotes, setQuotes] = useState<QuoteResult[]>(() => rooms.map((r) => r.quote));
  const [quoteError, setQuoteError] = useState<string | null>(null);
  // The page arrives with the price of the room alone.
  const [quotedKey, setQuotedKey] = useState<string>(() => keyFor("", rooms.map(() => [])));
  const [quoting, startQuote] = useTransition();
  const [consent, setConsent] = useState(false);
  const [offers, setOffers] = useState(false); // marketing consent: the guest's own tick, never pre-ticked
  const [state, formAction] = useFormState(actions.createBooking, INITIAL_STATE);
  const topRef = useRef<HTMLDivElement>(null);
  const [missed, miss] = useTryAgain();
  const offersBeds = (i: number) => rooms[i].room.bedOptions.length > 1;

  // What this guest typed earlier in the visit, on this room or another.
  useEffect(() => {
    const draft = loadBookingDraft(picks.map((p) => p.slug));
    if (draft) {
      const { addons: savedAddons, ...saved } = draft;
      setDetails((d) => ({
        ...d,
        ...saved,
        beds: rooms.map(({ room }, i) => {
          const bed = saved.beds[i];
          return bed && room.bedOptions.includes(bed) ? bed : "";
        }),
      }));
      const known: AddonSelectionMap = Object.fromEntries(
        Object.entries(savedAddons)
          .map(([slug, choice]) => {
            const addon = addons.find((a) => a.slug === slug);
            if (addon && choice.counts) return [slug, countsChoice(choice, rooms.map((_, i) => Math.min(choice.counts?.[i] ?? 0, addon.maxQuantity)))] as const;
            return [slug, { ...choice, quantity: addon ? Math.min(choice.quantity, addon.maxQuantity) : 0, without: choice.without?.filter((i) => i < rooms.length) }] as const;
          })
          .filter(([, choice]) => choice.quantity > 0)
      );
      // The car's two drives go by one number of cars.
      const [up, down] = [known[TRANSFER_UP_SLUG], known[TRANSFER_DOWN_SLUG]];
      if (up && down) {
        const quantity = Math.max(up.quantity, down.quantity);
        known[TRANSFER_UP_SLUG] = { ...up, quantity };
        known[TRANSFER_DOWN_SLUG] = { ...down, quantity };
      }
      setAddonSel(known);
      setPromo(saved.promoCode.trim().toUpperCase());
      if (saved.email || saved.specialRequests || saved.promoCode) setMoreOpen(true);
    }
    setRestored(true);
    // Once per set of rooms: what the guest changes after this is newer than the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomsKey]);

  useEffect(() => {
    if (restored) saveBookingDraft(roomsKey.split("~").map((p) => p.split(".")[0]), details, addonSel);
  }, [restored, roomsKey, details, addonSel]);

  const focusFirst = useCallback(
    (found: Record<string, string>) => {
      const bad = Object.keys(found).filter((k) => found[k]);
      const first = FIELD_ORDER.map((k) => bad.find((b) => (k.endsWith(".") ? b.startsWith(k) : b === k))).find(Boolean);
      if (!first) return;
      if (MORE_FIELDS.includes(first)) setMoreOpen(true);
      // After the fold has opened and the message under the field is in place.
      requestAnimationFrame(() => {
        const box = document.getElementById(`${uid}-${first}`);
        const field = box?.matches("input, textarea") ? box : box?.querySelector<HTMLElement>("input");
        box?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
        field?.focus({ preventScroll: true });
      });
    },
    [uid]
  );

  // Server-side validation failures map back onto the form fields.
  useEffect(() => {
    if (!state.error) return;
    if (state.error === "validation" && state.fields) {
      setErrors(state.fields);
      miss();
      const addonIssues = Object.fromEntries(
        Object.entries(state.fields)
          .filter(([k]) => k.startsWith("addon."))
          .map(([k, v]) => [k.slice("addon.".length), t(`validation.${v}`)])
      );
      setAddonErrors(addonIssues);
      if (Object.keys(addonIssues).length > 0) setExtrasOpen(true);
      focusFirst(state.fields);
      return;
    }
    if (state.error === "price_changed") setQuotedKey(""); // asks for the price again
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [state, t, focusFirst, miss]);

  function update<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setDetails((d) => ({ ...d, [key]: value }));
    clearError(key);
  }

  function clearError(key: string) {
    if (errors[key]) setErrors((e) => ({ ...e, [key]: "" }));
  }

  function updateBed(i: number, bed: BedType) {
    setDetails((d) => ({ ...d, beds: d.beds.map((b, at) => (at === i ? bed : b)) }));
    clearError(`bed.${i}`);
  }

  function updateAddon(slug: string, choice: AddonChoice) {
    setAddonSel((s) => ({ ...s, [slug]: choice }));
    if (addonErrors[slug]) setAddonErrors((e) => ({ ...e, [slug]: "" }));
  }

  function findErrors(d: FormValues): Record<string, string> {
    const parsed = guestDetailsSchema.safeParse(d);
    const found = parsed.success ? {} : fieldErrors(parsed.error);
    rooms.forEach((_, i) => {
      if (offersBeds(i) && !d.beds[i]) found[`bed.${i}`] = "bed";
    });
    return found;
  }

  /** A field that was filled in wrongly says so when the guest leaves it; an empty one waits for Confirm. */
  function checkOnLeave(key: "fullName" | "phone" | "email", d: FormValues = details) {
    if (!d[key].trim()) return;
    const problem = findErrors(d)[key];
    if (problem) setErrors((e) => ({ ...e, [key]: problem }));
  }

  function leavePhone() {
    // "+966 5…" typed or filled in whole: the country moves to its own field.
    const next = { ...details, ...splitPhone(details.phone, details.countryCode) };
    if (next.phone !== details.phone || next.countryCode !== details.countryCode) setDetails(next);
    checkOnLeave("phone", next);
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    const found = findErrors(details);
    if (!consent) found.consent = "consent";
    if (Object.keys(found).length > 0) {
      e.preventDefault();
      setErrors(found);
      miss();
      focusFirst(found);
    }
  }

  // The staff site counts who filled in their details; once per visit to this page.
  const complete = Object.keys(findErrors(details)).length === 0;
  const counted = useRef(false);
  useEffect(() => {
    if (!complete || counted.current) return;
    counted.current = true;
    trackEvent("booking_review", { room: first.room.slug });
  }, [complete, first.room.slug]);

  // Meta hears that the form was opened, from guests who allow it (lib/meta/pixel.ts).
  const openedAt = useRef(sumMoney(rooms.map((r) => r.quote)).total);
  useEffect(() => reportFormOpened(roomsKey.split("~").map((p) => p.split(".")[0]), openedAt.current), [roomsKey]);

  // A code typed and left alone applies itself, so Confirm never waits for a second tap.
  const typedPromo = details.promoCode.trim().toUpperCase();
  useEffect(() => {
    if (typedPromo === promo) return;
    const timer = setTimeout(() => setPromo(typedPromo), 900);
    return () => clearTimeout(timer);
  }, [typedPromo, promo]);

  // What we send to bk_quote: promo + the add-ons with a quantity, room by room. Serialised
  // so the effect below only re-quotes when something that affects the price changed.
  const extras: AddonSelectionInput[][] = rooms.map((_, i) =>
    addons
      .filter((a) => quantityIn(a, addonSel[a.slug], i, rooms.length) > 0)
      .map((a) => ({ slug: a.slug, quantity: quantityIn(a, addonSel[a.slug], i, rooms.length), note: addonSel[a.slug].note.trim().slice(0, ADDON_NOTE_MAX) }))
  );
  const quoteKey = keyFor(promo, extras);
  const latest = useRef({ promo, picks, extras });
  latest.current = { promo, picks, extras };

  // Re-quote (debounced) after every change of the extras or the code. The
  // confirm button waits until the shown total matches the selection.
  useEffect(() => {
    if (quotedKey === quoteKey) return;
    const timer = setTimeout(() => {
      startQuote(async () => {
        const { promo, picks, extras } = latest.current;
        const res = await actions.getQuotes({
          checkin,
          checkout,
          promoCode: promo || undefined,
          rooms: picks.map((p, i) => ({ ...p, addons: extras[i] })),
        });
        if (res.error) setQuoteError(res.error);
        else {
          setQuoteError(null);
          setQuotes(res.quotes);
        }
        setQuotedKey(quoteKey);
      });
    }, QUOTE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [quoteKey, quotedKey, actions, checkin, checkout]);

  const quoteStale = quoting || quotedKey !== quoteKey || typedPromo !== promo;
  // The last room went while the guest was booking: the note above says so, and the prices go (owner, 25 Dec).
  const soldOut = state.error === "sold_out";
  const quote = quotes[0];
  const codeUsed = quotes.find((q) => q.promo_applied);
  // Breakfast in an offer's price: the quote has it as a line at no charge (migration 0032).
  const included: Record<string, number[]> = {};
  quotes.forEach((q, i) => q.addons?.forEach((a) => a.unit_price === 0 && (included[a.slug] ??= []).push(i)));
  const inOffer = addons.filter((a) => included[a.slug]).map((a) => ta("includedName", { name: a.name }));
  // Shown with the stay on phones, where the price details start closed.
  const offerName = discountName(quotes.map((q) => q.offer), null, locale);
  const offerTag = offerName && (
    <p className="mt-3 w-fit rounded-[14px] bg-gold-500 px-3.5 py-1 text-[13px] font-semibold leading-snug text-ink" data-testid="booking-offer">
      {[offerName, ...inOffer].join(" · ")}
    </p>
  );
  const priceLines: PriceLines = {
    ...sumMoney(quotes),
    discount_pct: quote.discount_pct,
    // An offer goes by its name; a code alone keeps its percentage.
    discount_name: quotes.some((q) => q.offer) ? discountName(quotes.map((q) => q.offer), quotes.find((q) => q.promo_applied)?.promo_code, locale) : undefined,
    nightly: quote.nightly,
    addons: groupAddonLines(quotes.map((q) => q.addons ?? []), locale, nights),
    ...(several ? { rooms: rooms.map(({ room }, i) => ({ name: room.name, amount: quotes[i].room_subtotal, nightly: quotes[i].nightly })) } : {}),
  };
  const chosen = joinTransfers(
    addons.filter((a) => (addonSel[a.slug]?.quantity ?? 0) > 0 || included[a.slug]),
    (a) => a.slug,
    () => true,
    (up) => ({ ...up, name: TRANSFER_WAY_NAMES.both[locale] })
  );
  const total = tc("omrAmount", { amount: formatTotal(priceLines.total) });
  const guestsOf = (r: Pick<RoomPick, "adults" | "children">) => (
    <>
      {tc("adults", { count: r.adults, n: n(r.adults) })}
      {r.children > 0 && `${locale === "ar" ? "،" : ","} ${tc("children", { count: r.children, n: n(r.children) })}`}
    </>
  );
  // Back to the rooms: one room is searched again as it is, several stay picked while the dates change.
  const searchAgain = {
    pathname: "/book",
    query: several
      ? searchParamsFor({ checkin, checkout, adults: 2, children: 0 }, picks)
      : searchParamsFor({ checkin, checkout, adults: first.adults, children: first.children }),
  };
  const change = (
    <Link href={searchAgain} className="g-link">
      {t("changeDates")}
    </Link>
  );
  const addRoom = rooms.length < maxRooms && (
    <Link href={{ pathname: "/book", query: searchParamsFor({ checkin, checkout, adults: 2, children: 0 }, picks) }} className="g-link" data-testid="add-room">
      <Plus className="g-arrow-ext" strokeWidth={1.7} aria-hidden="true" />
      {t("addRoom")}
    </Link>
  );
  const roomList = several && (
    <ul data-testid="booking-rooms">
      {rooms.map(({ room, ...r }, i) => (
        <li key={i} className="flex items-center gap-4 border-t border-ink-line py-3.5 first:border-t-0 first:pt-0 last:pb-0">
          <div className="g-frame h-16 w-[4.5rem] shrink-0 rounded-[14px]">
            <Image src={room.images[0]} alt="" fill sizes="72px" className="object-cover" />
          </div>
          <div className="min-w-0 flex-1 text-sm leading-relaxed text-ink-soft">
            <p className="text-ink-mute">{t("roomNo", { n: n(i + 1) })}</p>
            <h3 className="text-base font-semibold leading-snug text-ink">{room.name}</h3>
            <p>{guestsOf(r)}</p>
          </div>
          <Link
            href={bookingFormHref({ checkin, checkout }, picks.filter((_, at) => at !== i))}
            onClick={(e) => {
              // A click that opens another tab leaves this form as it is.
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey) takeOutOfDraft(picks.map((p) => p.slug), i);
            }}
            aria-label={t("removeRoom", { n: n(i + 1), name: room.name })}
            className="g-icon g-icon-quiet shrink-0"
          >
            <X className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
  const country = COUNTRY_CODES.find((c) => c.code === details.countryCode)?.[locale] ?? details.countryCode;
  const error = (key: string) => errors[key] && t(`validation.${errors[key]}`, { country });

  return (
    <div ref={topRef} className="scroll-mt-28">
      {state.error && state.error !== "validation" && (
        <div role="alert" className="g-note-red g-enter mb-8">
          <p className="font-semibold">{t(several && state.error === "sold_out" ? "errors.sold_out_group" : `errors.${state.error}`, { n: n(state.error === "too_many_rooms" ? maxRooms : maxAdvanceDays) })}</p>
          {(state.error === "sold_out" || state.error === "min_stay" || state.error === "past_date" || state.error === "invalid_dates") && (
            <Link href={searchAgain} className="g-link mt-3 text-crimson-900">
              {t("searchAgain")}
            </Link>
          )}
          {state.error === "unknown" && (
            <a href={waLink(whatsapp)} target="_blank" rel="noopener noreferrer" className="g-link mt-3 text-crimson-900">
              {tc("whatsapp")}
            </a>
          )}
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:gap-14">
        {/* The stay in one glance, on top of the form (phones and tablets) ---- */}
        {several ? (
          <div className="g-card p-5 text-sm leading-relaxed text-ink-soft lg:hidden">
            <div className="flex items-end justify-between gap-3 border-b border-ink-line pb-4">
              <p>
                <span className="block text-base font-semibold text-ink">{tc("rooms", { count: rooms.length, n: n(rooms.length) })}</span>
                <span className="whitespace-nowrap">{formatLongDate(checkin, locale)}</span> – <span className="whitespace-nowrap">{formatLongDate(checkout, locale)}</span>
                <span className="block">{tc("nights", { count: nights, n: n(nights) })}</span>
              </p>
              {change}
            </div>
            {offerTag}
            <div className="mt-4">{roomList}</div>
            {addRoom && <div className="mt-5 border-t border-ink-line pt-5">{addRoom}</div>}
          </div>
        ) : (
          <div className="lg:hidden">
            <div className="g-card flex overflow-hidden">
              <div className="g-frame w-[30%] max-w-44 shrink-0 rounded-none">
                <Image src={first.room.images[0]} alt="" fill sizes="176px" className="object-cover" priority />
              </div>
              <div className="min-w-0 flex-1 p-4 text-sm leading-relaxed text-ink-soft sm:p-5">
                <h2 className="g-h4 text-xl">{first.room.name}</h2>
                <p className="mt-1.5">
                  <span className="whitespace-nowrap">{formatLongDate(checkin, locale)}</span> – <span className="whitespace-nowrap">{formatLongDate(checkout, locale)}</span>
                </p>
                <div className="flex items-end justify-between gap-3">
                  <p>
                    {tc("nights", { count: nights, n: n(nights) })} · {guestsOf(first)}
                  </p>
                  {change}
                </div>
                {offerTag}
              </div>
            </div>
            {addRoom && <div className="mt-5 px-1">{addRoom}</div>}
          </div>
        )}

        <form action={formAction} onSubmit={submit} noValidate className="min-w-0 sm:rounded-[30px] sm:border sm:border-ink-line sm:bg-white sm:p-10">
          <input type="hidden" name="rooms" value={roomsKey} />
          <input type="hidden" name="checkin" value={checkin} />
          <input type="hidden" name="checkout" value={checkout} />
          {extras.map((list, i) => (list.length > 0 ? <input key={i} type="hidden" name={`extras.${i}`} value={JSON.stringify(list)} /> : null))}
          <input type="hidden" name="locale" value={locale} />
          {/* What this guest was shown: the booking stops if the price has changed since (an offer that ended, a new rate). */}
          <input type="hidden" name="shownTotal" value={priceLines.total} />

          <h2 className="g-h3">{t("guestDetails")}</h2>

          <div className="mt-6 space-y-6">
            <div className="grid gap-6 xl:grid-cols-2 xl:gap-5">
              <Field id={`${uid}-fullName`} label={t("fullName")} error={error("fullName")}>
                <input
                  id={`${uid}-fullName`}
                  name="fullName"
                  type="text"
                  autoComplete="name"
                  required
                  value={details.fullName}
                  onChange={(e) => update("fullName", e.target.value)}
                  onBlur={() => checkOnLeave("fullName")}
                  placeholder={t("fullNamePlaceholder")}
                  aria-invalid={!!errors.fullName}
                  className="g-input"
                />
              </Field>

              <div>
                <label htmlFor={`${uid}-phone`} className="g-label">
                  {t("phone")}
                </label>
                <div className="grid gap-3 min-[360px]:grid-cols-[minmax(8.75rem,2fr)_3fr]" dir="ltr">
                  <select
                    name="countryCode"
                    aria-label={t("countryCode")}
                    autoComplete="tel-country-code"
                    value={details.countryCode}
                    onChange={(e) => {
                      update("countryCode", e.target.value);
                      clearError("phone");
                    }}
                    className="g-select pe-9 ps-[18px] text-[15px] tabular-nums"
                  >
                    {countriesFor(locale).map((c) => (
                      <option key={c.iso} value={c.code}>
                        {c.code} {locale === "ar" ? c.ar : c.en}
                      </option>
                    ))}
                  </select>
                  <input
                    id={`${uid}-phone`}
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    required
                    value={details.phone}
                    onChange={(e) => update("phone", e.target.value)}
                    onBlur={leavePhone}
                    placeholder={details.countryCode === "+968" ? t("phonePlaceholder") : undefined}
                    aria-invalid={!!errors.phone}
                    aria-describedby={`${uid}-phone-hint`}
                    className="g-input tabular-nums"
                  />
                </div>
                <p id={`${uid}-phone-hint`} role={errors.phone ? "alert" : undefined} className={errors.phone ? "g-error" : "g-hint"}>
                  {error("phone") || t("phoneHint")}
                </p>
              </div>
            </div>

            {rooms.map(({ room }, i) => {
              if (!offersBeds(i)) return null;
              const key = `bed.${i}`;
              const chosenBed = details.beds[i];
              return (
                <fieldset key={i} id={`${uid}-${key}`}>
                  <legend className="g-label">
                    {t("bedPreference")}
                    {several && <span className="font-normal text-ink-mute"> · {[t("roomNo", { n: n(i + 1) }), room.name.split(" — ")[0]].join(locale === "ar" ? "، " : ", ")}</span>}
                  </legend>
                  <div
                    className="g-track"
                    data-keep-clear
                    data-on={chosenBed ? "" : undefined}
                    data-invalid={errors[key] ? "" : undefined}
                    style={{ "--g-n": room.bedOptions.length, "--g-i": Math.max(0, room.bedOptions.findIndex((b) => b === chosenBed)) } as CSSProperties}
                  >
                    {room.bedOptions.map((bed) => (
                      <label key={bed} className={cn("g-choice", chosenBed === bed && "g-choice-on")}>
                        <input type="radio" name={key} value={bed} required checked={chosenBed === bed} onChange={() => updateBed(i, bed)} className="sr-only" />
                        {bed === "twin" ? t("bedTwin") : t("bedKing")}
                      </label>
                    ))}
                  </div>
                  {errors[key] && (
                    <p className="g-error" role="alert">
                      {error(key)}
                    </p>
                  )}
                </fieldset>
              );
            })}
          </div>

          <div className="mt-8 border-b border-ink-line">
            {addons.length > 0 && (
              <Fold
                label={t("extras")}
                hint={
                  chosen.length > 0 ? (
                    <span className="font-semibold text-ink">{chosen.map((a) => (included[a.slug]?.length === rooms.length ? ta("includedName", { name: a.name }) : a.name)).join(locale === "ar" ? "، " : ", ")}</span>
                  ) : (
                    t("extrasFrom", { amount: formatRate(Math.min(...addons.map((a) => a.price))) })
                  )
                }
                open={extrasOpen}
                onToggle={setExtrasOpen}
              >
                <AddonPicker addons={addons} nights={nights} roomNames={rooms.map(({ room }) => room.name)} selection={addonSel} onChange={updateAddon} errors={addonErrors} included={included} />
              </Fold>
            )}

            <Fold label={t("more")} hint={tc("optional")} open={moreOpen} onToggle={setMoreOpen}>
              <div className="space-y-6">
                <Field id={`${uid}-email`} label={t("email")} error={error("email")}>
                  <input
                    id={`${uid}-email`}
                    name="email"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    dir="ltr"
                    value={details.email}
                    onChange={(e) => update("email", e.target.value)}
                    onBlur={() => checkOnLeave("email")}
                    aria-invalid={!!errors.email}
                    className="g-input text-start"
                  />
                </Field>

                <Field id={`${uid}-specialRequests`} label={t("specialRequests")} hint={t("specialRequestsHint")} error={error("specialRequests")}>
                  <textarea
                    id={`${uid}-specialRequests`}
                    name="specialRequests"
                    rows={3}
                    maxLength={500}
                    value={details.specialRequests}
                    onChange={(e) => update("specialRequests", e.target.value)}
                    aria-invalid={!!errors.specialRequests}
                    className="g-textarea"
                  />
                </Field>

                <Field id={`${uid}-promoCode`} label={t("promoCode")}>
                  <div className="flex max-w-md items-center gap-3">
                    <input
                      id={`${uid}-promoCode`}
                      name="promoCode"
                      type="text"
                      autoComplete="off"
                      autoCapitalize="characters"
                      dir="ltr"
                      maxLength={30}
                      value={details.promoCode}
                      onChange={(e) => update("promoCode", e.target.value.toUpperCase())}
                      onBlur={() => setPromo(typedPromo)}
                      onKeyDown={(e) => {
                        // Enter here asks for the new price, not for the booking.
                        if (e.key !== "Enter") return;
                        e.preventDefault();
                        setPromo(typedPromo);
                      }}
                      className="g-input min-w-0 uppercase"
                    />
                    <button type="button" onClick={() => setPromo(typedPromo)} disabled={!typedPromo || typedPromo === promo} className="g-btn-outline g-btn-sm shrink-0">
                      {t("promoApply")}
                    </button>
                  </div>
                  {promo && !quoteStale && !quoteError && (
                    <p role="status" className={cn("mt-4", codeUsed ? "g-note-green" : "g-note")}>
                      {codeUsed ? t("promoApplied", { code: promo, pct: n(codeUsed.discount_pct) }) : quote.promo_valid ? t("promoOffer", { code: promo }) : t("promoInvalid", { code: promo })}
                    </p>
                  )}
                </Field>

                <fieldset>
                  <legend className="g-label">{t("preferredLang")}</legend>
                  <div className="g-track" data-on="" style={{ "--g-i": details.preferredLang === "ar" ? 1 : 0 } as CSSProperties}>
                    {(["en", "ar"] as const).map((lang) => (
                      <label key={lang} className={cn("g-choice", details.preferredLang === lang && "g-choice-on")}>
                        <input type="radio" name="preferredLang" value={lang} checked={details.preferredLang === lang} onChange={() => update("preferredLang", lang)} className="sr-only" />
                        {lang === "en" ? t("langEn") : t("langAr")}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </div>
            </Fold>

            {/* A computer has these lines beside the form all along. */}
            {!soldOut && (
              <Fold label={t("priceDetails")} className="lg:hidden">
                <PriceSummary quote={priceLines} taxes={taxes} locale={locale} />
              </Fold>
            )}
          </div>

          <section className="mt-7" aria-labelledby={`${uid}-policy`}>
            <h3 id={`${uid}-policy`} className="text-sm font-semibold text-ink">
              {t("cancellationPolicy")}
            </h3>
            <p className="g-small mt-1 leading-relaxed">{cancellationPolicy}</p>
          </section>

          <div className="mt-5 space-y-4 text-[15px] leading-relaxed text-ink-soft">
            <div>
              <label htmlFor={`${uid}-consent`} className="g-tap flex min-h-[46px] cursor-pointer items-start gap-3.5">
                <input
                  id={`${uid}-consent`}
                  name="consent"
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => {
                    setConsent(e.target.checked);
                    if (e.target.checked) clearError("consent");
                  }}
                  aria-invalid={!!errors.consent}
                  aria-describedby={errors.consent ? `${uid}-consent-error` : undefined}
                  data-keep-clear
                  className="g-check"
                />
                <span>
                  {t("consent")}{" "}
                  <Link href="/policies" target="_blank" className="g-inline">
                    {t("policiesLink")}
                  </Link>
                </span>
              </label>
              {errors.consent && (
                <p id={`${uid}-consent-error`} role="alert" className="g-error ms-5">
                  {error("consent")}
                </p>
              )}
            </div>
            <div className="flex items-start gap-3.5">
              <input
                id={`${uid}-offers`}
                name="offers"
                type="checkbox"
                checked={offers}
                onChange={(e) => setOffers(e.target.checked)}
                aria-describedby={`${uid}-offers-stop`}
                data-keep-clear
                className="g-check"
              />
              <div>
                <label htmlFor={`${uid}-offers`} className="cursor-pointer">
                  {t("offers")}
                </label>
                <p id={`${uid}-offers-stop`} className="g-small mt-0.5">
                  {t("offersStop")}{" "}
                  <a href="/terms" target="_blank" rel="noopener" className="g-inline">
                    {t("offersTerms")}
                  </a>
                </p>
              </div>
            </div>
          </div>

          {/* Pinned to the foot of the screen until the form ends. */}
          {!soldOut && (
            <div
              data-keep-clear
              className="sticky bottom-0 z-20 -mx-5 mt-7 border-t border-ink-line bg-paper px-5 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3 sm:-mx-10 sm:-mb-10 sm:rounded-b-[29px] sm:bg-white sm:px-10 sm:py-5"
            >
              {quoteError && !quoteStale && (
                <p role="alert" className="g-error mb-2 mt-0">
                  {t(`errors.${quoteError === "unknown" ? "unknown" : "quote_failed"}`)}
                </p>
              )}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
                <div className="flex items-baseline justify-between gap-4 sm:block" aria-live="polite">
                  <PayNote text={t("payShort")} pendingText={t("confirmingHint")} />
                  <p dir="ltr" data-testid="confirm-total" className={cn("g-price shrink-0 text-2xl transition-opacity duration-400 rtl:sm:text-right", quoteStale && "opacity-40")}>
                    {total}
                  </p>
                </div>
                <ConfirmButton disabled={quoteStale} bad={missed} label={missed ? tc("tryAgain") : t("confirm")} pendingLabel={t("confirming")} />
              </div>
            </div>
          )}
        </form>

        {/* Your stay, beside the form (computers) --------------------------- */}
        <aside className="hidden lg:sticky lg:top-28 lg:block lg:self-start">
          <div className="g-card overflow-hidden">
            {!several && (
              <div className="g-frame aspect-[5/2] rounded-none">
                <Image src={first.room.images[0]} alt={first.room.name} fill sizes="360px" className="object-cover" />
              </div>
            )}
            <div className="p-6">
              <h2 className="g-h4">{several ? tc("rooms", { count: rooms.length, n: n(rooms.length) }) : first.room.name}</h2>
              <dl className="mt-4 text-sm">
                <AsideRow label={t("dates")}>
                  <span className="block">{formatLongDate(checkin, locale)}</span>
                  <span className="g-small block text-xs">{t("checkInFrom", { time: times.check_in })}</span>
                  <span className="mt-1.5 block">{formatLongDate(checkout, locale)}</span>
                  <span className="g-small block text-xs">{t("checkOutBy", { time: times.check_out })}</span>
                </AsideRow>
                {!several && <AsideRow label={t("guests")}>{guestsOf(first)}</AsideRow>}
              </dl>
              {roomList && <div className="mt-1 border-t border-ink-line pt-4">{roomList}</div>}
              {!soldOut && (
                <div className={cn("mt-4 border-t border-ink-line pt-5 transition-opacity duration-400", quoteStale && "opacity-40")} aria-busy={quoteStale}>
                  <PriceSummary quote={priceLines} taxes={taxes} locale={locale} />
                </div>
              )}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
                {change}
                {addRoom}
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** What a price depends on, as one string: the code and the extras with their numbers. */
function keyFor(promo: string, extras: AddonSelectionInput[][]): string {
  return JSON.stringify({ promo, addons: extras.map((list) => list.map((a) => [a.slug, a.quantity])) });
}

/** One closed line of the form that opens on a tap. Its fields travel with the form either way. */
function Fold({
  label,
  hint,
  open,
  onToggle,
  className,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <details open={open} onToggle={(e) => onToggle?.(e.currentTarget.open)} className={cn("group/fold border-t border-ink-line", className)}>
      <summary className="g-line min-h-[60px] py-2 [&::-webkit-details-marker]:hidden">
        <span className="text-base font-semibold text-ink">{label}</span>
        <span className="flex max-w-[55%] shrink-0 items-center gap-3 text-sm text-ink-mute">
          <span className="min-w-0 text-end">{hint}</span>
          <ChevronDown className="g-line-arrow" strokeWidth={1.7} aria-hidden="true" />
        </span>
      </summary>
      {/* The inset keeps the fields' focus rings clear of the clipping wrapper. */}
      <div className="g-details-body -mx-1">
        <div>
          <div className="px-1 pb-7 pt-3">{children}</div>
        </div>
      </div>
    </details>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string | false;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="g-label">
        {label}
      </label>
      {children}
      {error ? (
        <p className="g-error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="g-hint">{hint}</p>
      ) : null}
    </div>
  );
}

function AsideRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-t border-ink-line py-3 first:border-t-0 first:pt-0">
      <dt className="text-ink-mute">{label}</dt>
      <dd className="text-end text-ink">{children}</dd>
    </div>
  );
}

function ConfirmButton({ disabled, bad, label, pendingLabel }: { disabled: boolean; bad: boolean; label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={disabled && !pending} aria-busy={pending || undefined} data-bad={bad ? "" : undefined} className="g-btn-gold w-full sm:mx-0 sm:w-auto sm:min-w-[19rem]">
      <span aria-live="polite">{pending ? pendingLabel : label}</span>
      <ArrowRight className="g-btn-arrow" strokeWidth={1.7} aria-hidden="true" />
    </button>
  );
}

/** "Pay at the hotel" beside the total; while the booking is being made it asks the guest to wait. */
function PayNote({ text, pendingText }: { text: string; pendingText: string }) {
  const { pending } = useFormStatus();
  return <p className="text-sm text-ink-soft">{pending ? pendingText : text}</p>;
}
