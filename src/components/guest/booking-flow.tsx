"use client";

import Image from "next/image";
import { useCallback, useEffect, useId, useRef, useState, useTransition, type CSSProperties, type FormEvent } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { useTranslations } from "next-intl";
import { ArrowRight, ChevronDown } from "lucide-react";
import { Link, type Locale } from "@/i18n/routing";
import { COUNTRY_CODES } from "@/lib/phone";
import type { BedType } from "@/lib/booking-engine/beds";
import { formatLongDate } from "@/lib/booking-engine/dates";
import { formatTotal, nightsBetween, type TaxSettings } from "@/lib/booking-engine/pricing";
import type { QuoteResult } from "@/lib/bk/types";
import { cn } from "@/lib/utils";
import type { CreateBookingState, QuoteState } from "@/app/[locale]/(guest)/book/[slug]/actions";
import { AddonPicker, type AddonSelectionMap } from "./addon-picker";
import { PriceSummary, type PriceLines } from "./price-summary";
import { useTryAgain } from "./use-try-again";
import { trackEvent } from "./analytics-tracker";
import { loadBookingDraft, saveBookingDraft } from "./booking-draft";
import { formatRate, n, quoteAddonLines, waLink, type LocalizedAddon, type LocalizedRoom } from "./lib";
import { ADDON_NOTE_MAX, fieldErrors, guestDetailsSchema, searchParamsFor, splitPhone, type AddonSelectionInput, type SearchQuery } from "./schemas";

// The whole booking on one screen (owner, 25 Dec 2026): name, WhatsApp number
// and bed, with everything optional folded under them. The dates and the total
// stay in view: in the card on top and the bar pinned to the foot of a phone,
// in the sticky aside on a computer. What a guest typed survives a reload and
// a look at another room (booking-draft.ts).

export interface BookingFlowProps {
  locale: Locale;
  room: LocalizedRoom;
  query: SearchQuery;
  initialQuote: QuoteResult;
  taxes: TaxSettings;
  times: { check_in: string; check_out: string };
  cancellationPolicy: string;
  maxAdvanceDays: number;
  whatsapp: string;
  /** Active add-ons (meals, APEX Zipline, transfers); empty when the catalogue is unavailable. */
  addons: LocalizedAddon[];
  actions: {
    getQuote: (input: unknown) => Promise<QuoteState>;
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
  /** Chosen bed layout; "" until the guest picks one (only for rooms that offer a choice). */
  bedPreference: BedType | "";
  specialRequests: string;
  promoCode: string;
}

const INITIAL_STATE: CreateBookingState = { error: null };
/** Top to bottom as on the page: the first one with a problem gets the focus. */
const FIELD_ORDER = ["fullName", "phone", "bedPreference", "email", "specialRequests", "promoCode", "consent"] as const;
const MORE_FIELDS = ["email", "specialRequests", "promoCode"];

export function BookingFlow({ locale, room, query, initialQuote, taxes, times, cancellationPolicy, maxAdvanceDays, whatsapp, addons, actions }: BookingFlowProps) {
  const t = useTranslations("booking");
  const ts = useTranslations("search");
  const tc = useTranslations("common");
  const uid = useId();
  const nights = nightsBetween(query.checkin, query.checkout);

  const [details, setDetails] = useState<FormValues>({
    fullName: "",
    email: "",
    countryCode: "+968",
    phone: "",
    preferredLang: locale,
    bedPreference: "",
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
  const [quote, setQuote] = useState<QuoteResult>(initialQuote);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  // The page arrives with the price of the room alone.
  const [quotedKey, setQuotedKey] = useState<string>(() => keyFor("", []));
  const [quoting, startQuote] = useTransition();
  const [consent, setConsent] = useState(false);
  const [offers, setOffers] = useState(false); // marketing consent: the guest's own tick, never pre-ticked
  const [state, formAction] = useFormState(actions.createBooking, INITIAL_STATE);
  const topRef = useRef<HTMLDivElement>(null);
  const [missed, miss] = useTryAgain();
  const offersBeds = room.bedOptions.length > 1;

  // What this guest typed earlier in the visit, on this room or another.
  useEffect(() => {
    const draft = loadBookingDraft(room.slug);
    if (draft) {
      const { addons: savedAddons, ...saved } = draft;
      setDetails((d) => ({
        ...d,
        ...saved,
        bedPreference: saved.bedPreference && room.bedOptions.includes(saved.bedPreference) ? saved.bedPreference : "",
      }));
      const known = Object.fromEntries(
        Object.entries(savedAddons)
          .map(([slug, choice]) => {
            const addon = addons.find((a) => a.slug === slug);
            return [slug, { ...choice, quantity: addon ? Math.min(choice.quantity, addon.maxQuantity) : 0 }] as const;
          })
          .filter(([, choice]) => choice.quantity > 0)
      );
      setAddonSel(known);
      setPromo(saved.promoCode.trim().toUpperCase());
      if (saved.email || saved.specialRequests || saved.promoCode) setMoreOpen(true);
    }
    setRestored(true);
    // Once per room: what the guest changes after this is newer than the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.slug]);

  useEffect(() => {
    if (restored) saveBookingDraft(room.slug, details, addonSel);
  }, [restored, room.slug, details, addonSel]);

  const focusFirst = useCallback(
    (found: Record<string, string>) => {
      const first = FIELD_ORDER.find((k) => found[k]);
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
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [state, t, focusFirst, miss]);

  function update<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setDetails((d) => ({ ...d, [key]: value }));
    clearError(key);
  }

  function clearError(key: string) {
    if (errors[key]) setErrors((e) => ({ ...e, [key]: "" }));
  }

  function updateAddon(slug: string, choice: { quantity: number; note: string }) {
    setAddonSel((s) => ({ ...s, [slug]: choice }));
    if (addonErrors[slug]) setAddonErrors((e) => ({ ...e, [slug]: "" }));
  }

  function findErrors(d: FormValues): Record<string, string> {
    const parsed = guestDetailsSchema.safeParse(d);
    const found = parsed.success ? {} : fieldErrors(parsed.error);
    if (offersBeds && !d.bedPreference) found.bedPreference = "bed";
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
    trackEvent("booking_review", { room: room.slug });
  }, [complete, room.slug]);

  // A code typed and left alone applies itself, so Confirm never waits for a second tap.
  const typedPromo = details.promoCode.trim().toUpperCase();
  useEffect(() => {
    if (typedPromo === promo) return;
    const timer = setTimeout(() => setPromo(typedPromo), 900);
    return () => clearTimeout(timer);
  }, [typedPromo, promo]);

  // What we send to bk_quote: promo + the add-ons with a quantity. Serialised
  // so the effect below only re-quotes when something that affects the price changed.
  const addonInputs: AddonSelectionInput[] = addons
    .map((a) => ({ slug: a.slug, quantity: addonSel[a.slug]?.quantity ?? 0, note: (addonSel[a.slug]?.note ?? "").trim().slice(0, ADDON_NOTE_MAX) }))
    .filter((a) => Number(a.quantity) > 0);
  const quoteKey = keyFor(promo, addonInputs);
  const latest = useRef({ promo, addons: addonInputs });
  latest.current = { promo, addons: addonInputs };

  // Re-quote (debounced) after every change of the extras or the code. The
  // confirm button waits until the shown total matches the selection.
  useEffect(() => {
    if (quotedKey === quoteKey) return;
    const timer = setTimeout(() => {
      startQuote(async () => {
        const res = await actions.getQuote({
          slug: room.slug,
          checkin: query.checkin,
          checkout: query.checkout,
          adults: query.adults,
          children: query.children,
          promoCode: latest.current.promo || undefined,
          addons: latest.current.addons,
        });
        if (res.error) setQuoteError(res.error);
        else {
          setQuoteError(null);
          setQuote(res.quote);
        }
        setQuotedKey(quoteKey);
      });
    }, QUOTE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [quoteKey, quotedKey, actions, room.slug, query.checkin, query.checkout, query.adults, query.children]);

  const quoteStale = quoting || quotedKey !== quoteKey || typedPromo !== promo;
  // The last room went while the guest was booking: the note above says so, and the prices go (owner, 25 Dec).
  const soldOut = state.error === "sold_out";
  const priceLines: PriceLines = { ...quote, addons: quoteAddonLines(quote.addons ?? [], locale, nights) };
  const chosen = addons.filter((a) => (addonSel[a.slug]?.quantity ?? 0) > 0);
  const total = tc("omrAmount", { amount: formatTotal(quote.total) });
  const guests = (
    <>
      {tc("adults", { count: query.adults, n: n(query.adults) })}
      {query.children > 0 && <>, {tc("children", { count: query.children, n: n(query.children) })}</>}
    </>
  );
  const change = (
    <Link href={{ pathname: "/book", query: searchParamsFor(query) }} className="g-link">
      {t("changeDates")}
    </Link>
  );
  const error = (key: string) => errors[key] && t(`validation.${errors[key]}`);

  return (
    <div ref={topRef} className="scroll-mt-28">
      {state.error && state.error !== "validation" && (
        <div role="alert" className="g-note-red g-enter mb-8">
          <p className="font-semibold">{t(`errors.${state.error}`, { n: n(maxAdvanceDays) })}</p>
          {(state.error === "sold_out" || state.error === "min_stay" || state.error === "past_date" || state.error === "invalid_dates") && (
            <Link href={{ pathname: "/book", query: searchParamsFor(query) }} className="g-link mt-3 text-crimson-900">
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
        <div className="g-card flex overflow-hidden lg:hidden">
          <div className="g-frame w-[30%] max-w-44 shrink-0 rounded-none">
            <Image src={room.images[0]} alt="" fill sizes="176px" className="object-cover" priority />
          </div>
          <div className="min-w-0 flex-1 p-4 text-sm leading-relaxed text-ink-soft sm:p-5">
            <h2 className="g-h4 text-xl">{room.name}</h2>
            <p className="mt-1.5">
              <span className="whitespace-nowrap">{formatLongDate(query.checkin, locale)}</span> – <span className="whitespace-nowrap">{formatLongDate(query.checkout, locale)}</span>
            </p>
            <div className="flex items-end justify-between gap-3">
              <p>
                {tc("nights", { count: nights, n: n(nights) })} · {guests}
              </p>
              {change}
            </div>
          </div>
        </div>

        <form action={formAction} onSubmit={submit} noValidate className="min-w-0 sm:rounded-[30px] sm:border sm:border-ink-line sm:bg-white sm:p-10">
          <input type="hidden" name="slug" value={room.slug} />
          <input type="hidden" name="checkin" value={query.checkin} />
          <input type="hidden" name="checkout" value={query.checkout} />
          <input type="hidden" name="adults" value={query.adults} />
          <input type="hidden" name="children" value={query.children} />
          <input type="hidden" name="locale" value={locale} />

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
                    {COUNTRY_CODES.map((c) => (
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
                    placeholder={t("phonePlaceholder")}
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

            {offersBeds && (
              <fieldset id={`${uid}-bedPreference`}>
                <legend className="g-label">{t("bedPreference")}</legend>
                <div
                  className="g-track"
                  data-keep-clear
                  data-on={details.bedPreference ? "" : undefined}
                  data-invalid={errors.bedPreference ? "" : undefined}
                  style={{ "--g-n": room.bedOptions.length, "--g-i": Math.max(0, room.bedOptions.findIndex((b) => b === details.bedPreference)) } as CSSProperties}
                >
                  {room.bedOptions.map((bed) => (
                    <label key={bed} className={cn("g-choice", details.bedPreference === bed && "g-choice-on")}>
                      <input
                        type="radio"
                        name="bedPreference"
                        value={bed}
                        required
                        checked={details.bedPreference === bed}
                        onChange={() => update("bedPreference", bed)}
                        className="sr-only"
                      />
                      {bed === "twin" ? t("bedTwin") : t("bedKing")}
                    </label>
                  ))}
                </div>
                {errors.bedPreference && (
                  <p className="g-error" role="alert">
                    {error("bedPreference")}
                  </p>
                )}
              </fieldset>
            )}
          </div>

          <div className="mt-8 border-b border-ink-line">
            {addons.length > 0 && (
              <Fold
                label={t("extras")}
                hint={
                  chosen.length > 0 ? (
                    <span className="font-semibold text-ink">{chosen.map((a) => a.name).join(locale === "ar" ? "، " : ", ")}</span>
                  ) : (
                    t("extrasFrom", { amount: formatRate(Math.min(...addons.map((a) => a.price))) })
                  )
                }
                open={extrasOpen}
                onToggle={setExtrasOpen}
              >
                <AddonPicker addons={addons} nights={nights} selection={addonSel} onChange={updateAddon} errors={addonErrors} />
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
                    <p role="status" className={cn("mt-4", quote.promo_valid ? "g-note-green" : "g-note")}>
                      {quote.promo_valid ? t("promoApplied", { code: promo, pct: n(quote.discount_pct) }) : t("promoInvalid", { code: promo })}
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
            <div className="g-frame aspect-[5/2] rounded-none">
              <Image src={room.images[0]} alt={room.name} fill sizes="360px" className="object-cover" />
            </div>
            <div className="p-6">
              <h2 className="g-h4">{room.name}</h2>
              <dl className="mt-4 text-sm">
                <AsideRow label={t("dates")}>
                  <span className="block">{formatLongDate(query.checkin, locale)}</span>
                  <span className="g-small block text-xs">{t("checkInFrom", { time: times.check_in })}</span>
                  <span className="mt-1.5 block">{formatLongDate(query.checkout, locale)}</span>
                  <span className="g-small block text-xs">{t("checkOutBy", { time: times.check_out })}</span>
                </AsideRow>
                <AsideRow label={t("guests")}>{guests}</AsideRow>
              </dl>
              {!soldOut && (
                <div className={cn("mt-2 border-t border-ink-line pt-5 transition-opacity duration-400", quoteStale && "opacity-40")} aria-busy={quoteStale}>
                  <PriceSummary quote={priceLines} taxes={taxes} locale={locale} />
                </div>
              )}
              <div className="mt-5">{change}</div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

/** What a price depends on, as one string: the code and the extras with their numbers. */
function keyFor(promo: string, addons: AddonSelectionInput[]): string {
  return JSON.stringify({ promo, addons: addons.map((a) => [a.slug, a.quantity]) });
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
