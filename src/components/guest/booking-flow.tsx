"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState, useTransition, type CSSProperties, type FormEvent } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { useTranslations } from "next-intl";
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";
import { Link, type Locale } from "@/i18n/routing";
import { COUNTRY_CODES } from "@/lib/phone";
import { bedLabel, type BedType } from "@/lib/booking-engine/beds";
import { formatLongDate } from "@/lib/booking-engine/dates";
import { nightsBetween, type TaxSettings } from "@/lib/booking-engine/pricing";
import type { QuoteResult } from "@/lib/bk/types";
import { cn } from "@/lib/utils";
import type { CreateBookingState, QuoteState } from "@/app/[locale]/(guest)/book/[slug]/actions";
import { AddonPicker, type AddonSelectionMap } from "./addon-picker";
import { PriceSummary, type PriceLines } from "./price-summary";
import { armOpening, disarmOpening } from "./opening";
import { useTryAgain } from "./use-try-again";
import { trackEvent } from "./analytics-tracker";
import { n, quoteAddonLines, waLink, type LocalizedAddon, type LocalizedRoom } from "./lib";
import {
  ADDON_NOTE_MAX,
  NATIONALITY_CODES,
  fieldErrors,
  guestDetailsSchema,
  searchParamsFor,
  type AddonSelectionInput,
  type NationalityCode,
  type SearchQuery,
} from "./schemas";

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

type Step = 1 | 2;

interface FormValues {
  fullName: string;
  email: string;
  countryCode: string;
  phone: string;
  nationality: NationalityCode | "";
  otherNationality: string;
  preferredLang: "en" | "ar";
  /** Chosen bed layout; "" until the guest picks one (only for rooms that offer a choice). */
  bedPreference: BedType | "";
  specialRequests: string;
  promoCode: string;
}

const INITIAL_STATE: CreateBookingState = { error: null };

export function BookingFlow({ locale, room, query, initialQuote, taxes, times, cancellationPolicy, maxAdvanceDays, whatsapp, addons, actions }: BookingFlowProps) {
  const t = useTranslations("booking");
  const tc = useTranslations("common");
  const uid = useId();
  const nights = nightsBetween(query.checkin, query.checkout);

  const [step, setStep] = useState<Step>(1);
  const [details, setDetails] = useState<FormValues>({
    fullName: "",
    email: "",
    countryCode: "+968",
    phone: "",
    nationality: "",
    otherNationality: "",
    preferredLang: locale,
    bedPreference: "",
    specialRequests: "",
    promoCode: "",
  });
  const [addonSel, setAddonSel] = useState<AddonSelectionMap>({});
  const [addonErrors, setAddonErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [quote, setQuote] = useState<QuoteResult>(initialQuote);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quotedKey, setQuotedKey] = useState<string | null>(null);
  const [quoting, startQuote] = useTransition();
  const [consent, setConsent] = useState(false);
  const [consentError, setConsentError] = useState(false);
  const [offers, setOffers] = useState(false); // marketing consent: the guest's own tick, never pre-ticked
  const [state, formAction] = useFormState(actions.createBooking, INITIAL_STATE);
  const topRef = useRef<HTMLDivElement>(null);
  const [missed, miss] = useTryAgain();

  // Server-side validation failures map back onto the form fields.
  useEffect(() => {
    if (state.error === "validation" && state.fields) {
      setErrors(state.fields);
      if (state.fields.consent) setConsentError(true);
      const addonIssues = Object.fromEntries(
        Object.entries(state.fields)
          .filter(([k]) => k.startsWith("addon."))
          .map(([k, v]) => [k.slice("addon.".length), t(`validation.${v}`)])
      );
      setAddonErrors(addonIssues);
      const onlyReview = Object.keys(state.fields).every((k) => k === "consent" || k.startsWith("addon."));
      if (!onlyReview) setStep(1);
    }
    if (state.error) topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [state, t]);

  function update<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setDetails((d) => ({ ...d, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: "" }));
  }

  function updateAddon(slug: string, choice: { quantity: number; note: string }) {
    setAddonSel((s) => ({ ...s, [slug]: choice }));
    if (addonErrors[slug]) setAddonErrors((e) => ({ ...e, [slug]: "" }));
  }

  const offersBeds = room.bedOptions.length > 1;

  function toReview(e: FormEvent) {
    e.preventDefault();
    const parsed = guestDetailsSchema.safeParse(details);
    const fe = parsed.success ? {} : fieldErrors(parsed.error);
    if (offersBeds && !details.bedPreference) fe.bedPreference = "bed";
    if (Object.keys(fe).length > 0) {
      setErrors(fe);
      miss();
      const first = document.getElementById(`${uid}-${Object.keys(fe)[0]}`);
      (first?.querySelector("input") ?? first)?.focus({ preventScroll: true });
      first?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      return;
    }
    setErrors({});
    setStep(2);
    trackEvent("booking_review", { room: room.slug });
    // Always refresh the quote on entering the review step (availability may have moved).
    setQuotedKey(null);
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const steps = [t("steps.details"), t("steps.review"), t("steps.confirm")];
  const cleanPromo = details.promoCode.trim().toUpperCase();
  const visualStep = submitting ? 3 : step;

  // What we send to bk_quote: promo + the add-ons with a quantity. Serialised
  // so the effect below only re-quotes when something that affects the price changed.
  const addonInputs: AddonSelectionInput[] = addons
    .map((a) => ({ slug: a.slug, quantity: addonSel[a.slug]?.quantity ?? 0, note: (addonSel[a.slug]?.note ?? "").trim().slice(0, ADDON_NOTE_MAX) }))
    .filter((a) => a.quantity > 0);
  const quoteKey = JSON.stringify({ promo: cleanPromo, addons: addonInputs.map((a) => [a.slug, a.quantity]) });
  const latest = useRef({ promo: cleanPromo, addons: addonInputs });
  latest.current = { promo: cleanPromo, addons: addonInputs };

  // Re-quote on entering the review step and (debounced) after every add-on
  // change. The confirm button waits until the shown total matches the selection.
  useEffect(() => {
    if (step !== 2 || quotedKey === quoteKey) return;
    const timer = setTimeout(
      () => {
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
      },
      quotedKey === null ? 0 : QUOTE_DEBOUNCE_MS
    );
    return () => clearTimeout(timer);
  }, [step, quoteKey, quotedKey, actions, room.slug, query.checkin, query.checkout, query.adults, query.children]);

  const quoteStale = quoting || quotedKey !== quoteKey;
  // The last room went while the guest was booking: the note above says so, and the prices go (owner, 25 Dec).
  const soldOut = state.error === "sold_out";
  const priceLines: PriceLines = { ...quote, addons: quoteAddonLines(quote.addons ?? [], locale, nights) };

  return (
    <div ref={topRef} className="scroll-mt-28">
      {/* Step indicator ------------------------------------------------- */}
      <ol className="flex items-center gap-3 sm:gap-5" aria-label={t("stepLabel", { n: n(visualStep) })}>
        {steps.map((label, i) => {
          const num = i + 1;
          const active = num === visualStep;
          const done = num < visualStep;
          return (
            <li key={label} className="flex items-center gap-3 sm:gap-5">
              <span className="flex items-center gap-3">
                <span
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-display text-lg leading-none lining-nums tabular-nums transition-colors duration-600 rtl:font-display-ar",
                    active ? "border-ink bg-ink text-paper" : done ? "border-gold-500 text-gold-700" : "border-ink-line text-ink-mute"
                  )}
                >
                  {done ? <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" /> : num}
                </span>
                <span className={cn("g-eyebrow hidden sm:inline", active ? "text-ink" : done ? "text-ink-soft" : "text-ink-mute")}>{label}</span>
              </span>
              {num < 3 && <span className={cn("h-px w-6 sm:w-10", done ? "bg-gold-500" : "bg-ink-line")} aria-hidden="true" />}
            </li>
          );
        })}
      </ol>

      {state.error && state.error !== "validation" && (
        <div role="alert" className="g-note-red g-enter mt-8">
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

      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:gap-14">
        <div className="min-w-0">
          {/* Re-keyed per step so the panel rises in softly on every change (.g-enter); the forms inside are unchanged. */}
          <div key={step} className="g-enter">
            {step === 1 && (
              <form onSubmit={toReview} noValidate className="g-card p-6 sm:p-10">
                <h2 className="g-h3">{t("guestDetails")}</h2>
                <p className="g-body mt-3 max-w-xl">{t("guestDetailsHint")}</p>

                <div className="mt-8 space-y-7">
                  <Field id={`${uid}-fullName`} label={t("fullName")} error={errors.fullName && t(`validation.${errors.fullName}`)}>
                    <input
                      id={`${uid}-fullName`}
                      name="fullName"
                      type="text"
                      autoComplete="name"
                      required
                      value={details.fullName}
                      onChange={(e) => update("fullName", e.target.value)}
                      placeholder={t("fullNamePlaceholder")}
                      aria-invalid={!!errors.fullName}
                      className="g-input"
                    />
                  </Field>

                  <div>
                    <span className="g-label">{t("phone")}</span>
                    <div className="grid grid-cols-[minmax(8.75rem,2fr)_3fr] gap-3" dir="ltr">
                      <div>
                        <label htmlFor={`${uid}-countryCode`} className="sr-only">
                          {t("countryCode")}
                        </label>
                        <select
                          id={`${uid}-countryCode`}
                          name="countryCode"
                          value={details.countryCode}
                          onChange={(e) => update("countryCode", e.target.value)}
                          className="g-select text-[15px] tabular-nums"
                        >
                          {COUNTRY_CODES.map((c) => (
                            <option key={c.iso} value={c.code}>
                              {c.code} {locale === "ar" ? c.ar : c.en}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label htmlFor={`${uid}-phone`} className="sr-only">
                          {t("phoneNumber")}
                        </label>
                        <input
                          id={`${uid}-phone`}
                          name="phone"
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel-national"
                          required
                          value={details.phone}
                          onChange={(e) => update("phone", e.target.value)}
                          placeholder={t("phonePlaceholder")}
                          aria-invalid={!!errors.phone}
                          aria-describedby={`${uid}-phone-hint`}
                          className="g-input tabular-nums"
                        />
                      </div>
                    </div>
                    {errors.phone ? (
                      <p className="g-error" role="alert">
                        {t(`validation.${errors.phone}`)}
                      </p>
                    ) : (
                      <p id={`${uid}-phone-hint`} className="g-hint">
                        {t("phoneHint")}
                      </p>
                    )}
                  </div>

                  {/* No hint: the phone hint above already says where the confirmation goes. */}
                  <Field id={`${uid}-email`} label={t("email")} optional error={errors.email && t(`validation.${errors.email}`)}>
                    <input
                      id={`${uid}-email`}
                      name="email"
                      type="email"
                      autoComplete="email"
                      inputMode="email"
                      dir="ltr"
                      value={details.email}
                      onChange={(e) => update("email", e.target.value)}
                      aria-invalid={!!errors.email}
                      className="g-input text-start"
                    />
                  </Field>

                  <div className="grid gap-7 sm:grid-cols-2 sm:gap-5">
                    <Field id={`${uid}-nationality`} label={t("nationality")} error={errors.nationality && t(`validation.${errors.nationality}`)}>
                      <select
                        id={`${uid}-nationality`}
                        name="nationality"
                        required
                        value={details.nationality}
                        onChange={(e) => update("nationality", e.target.value as NationalityCode | "")}
                        aria-invalid={!!errors.nationality}
                        className="g-select"
                      >
                        <option value="" disabled>
                          {t("nationalityPlaceholder")}
                        </option>
                        {NATIONALITY_CODES.map((code) => (
                          <option key={code} value={code}>
                            {t(`nationalities.${code}`)}
                          </option>
                        ))}
                      </select>
                    </Field>
                    {details.nationality === "OTHER" && (
                      <Field id={`${uid}-otherNationality`} label={t("otherNationality")} error={errors.otherNationality && t(`validation.${errors.otherNationality}`)}>
                        <input
                          id={`${uid}-otherNationality`}
                          name="otherNationality"
                          type="text"
                          autoComplete="country-name"
                          value={details.otherNationality}
                          onChange={(e) => update("otherNationality", e.target.value)}
                          aria-invalid={!!errors.otherNationality}
                          className="g-input"
                        />
                      </Field>
                    )}
                  </div>

                  <fieldset>
                    <legend className="g-label">{t("preferredLang")}</legend>
                    <div className="g-track" data-on="" style={{ "--g-i": details.preferredLang === "ar" ? 1 : 0 } as CSSProperties}>
                      {(["en", "ar"] as const).map((lang) => (
                        <label key={lang} className={cn("g-choice", details.preferredLang === lang && "g-choice-on")}>
                          <input
                            type="radio"
                            name="preferredLang"
                            value={lang}
                            checked={details.preferredLang === lang}
                            onChange={() => update("preferredLang", lang)}
                            className="sr-only"
                          />
                          {lang === "en" ? t("langEn") : t("langAr")}
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  {offersBeds && (
                    <fieldset>
                      <legend className="g-label">{t("bedPreference")}</legend>
                      <div
                        className="g-track"
                        id={`${uid}-bedPreference`}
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
                      {/* The two choices say it all; only an error needs a line under them. */}
                      {errors.bedPreference && (
                        <p className="g-error" role="alert">
                          {t(`validation.${errors.bedPreference}`)}
                        </p>
                      )}
                    </fieldset>
                  )}

                  <Field id={`${uid}-specialRequests`} label={t("specialRequests")} optional hint={t("specialRequestsHint")} error={errors.specialRequests && t(`validation.${errors.specialRequests}`)}>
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

                  <Field id={`${uid}-promoCode`} label={t("promoCode")} optional>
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
                      className="g-input max-w-xs uppercase"
                    />
                  </Field>
                </div>

                <div className="mt-10 flex flex-col-reverse gap-3 border-t border-ink-line pt-8 sm:flex-row sm:items-center sm:justify-between">
                  <Link href={{ pathname: "/book", query: searchParamsFor(query) }} className="g-btn-ghost">
                    <ArrowLeft className="g-arrow-back h-3.5 w-3.5" aria-hidden="true" />
                    {t("back")}
                  </Link>
                  <button type="submit" className="g-btn-primary w-full sm:mx-0 sm:w-auto" data-bad={missed ? "" : undefined}>
                    <span aria-live="polite">{missed ? tc("tryAgain") : t("continue")}</span>
                    <ArrowRight className="g-btn-arrow" aria-hidden="true" />
                  </button>
                </div>
              </form>
            )}

            {step === 2 && (
              <form
                action={formAction}
                className="g-card p-6 sm:p-10"
                onSubmit={(e) => {
                  if (!consent) {
                    e.preventDefault();
                    setConsentError(true);
                    miss();
                    document.getElementById(`${uid}-consent`)?.focus();
                    return;
                  }
                  armOpening(e.currentTarget.querySelector<HTMLElement>('button[type="submit"]'));
                }}
              >
                <h2 className="g-h3">{t("reviewTitle")}</h2>

                {/* Everything the action needs travels as hidden fields. */}
                <input type="hidden" name="fullName" value={details.fullName} />
                <input type="hidden" name="email" value={details.email} />
                <input type="hidden" name="countryCode" value={details.countryCode} />
                <input type="hidden" name="phone" value={details.phone} />
                <input type="hidden" name="nationality" value={details.nationality} />
                <input type="hidden" name="otherNationality" value={details.otherNationality} />
                <input type="hidden" name="preferredLang" value={details.preferredLang} />
                <input type="hidden" name="bedPreference" value={details.bedPreference} />
                <input type="hidden" name="specialRequests" value={details.specialRequests} />
                <input type="hidden" name="promoCode" value={cleanPromo} />
                <input type="hidden" name="slug" value={room.slug} />
                <input type="hidden" name="checkin" value={query.checkin} />
                <input type="hidden" name="checkout" value={query.checkout} />
                <input type="hidden" name="adults" value={query.adults} />
                <input type="hidden" name="children" value={query.children} />
                <input type="hidden" name="locale" value={locale} />

                <dl className="mt-8 border-b border-ink-line">
                  <ReviewRow label={t("guestSummary")}>
                    <span className="font-semibold text-ink">{details.fullName}</span>
                    <span dir="ltr" className="block text-ink-soft rtl:text-end">
                      {details.countryCode} {details.phone}
                    </span>
                    {details.email && (
                      <span dir="ltr" className="block text-ink-soft rtl:text-end">
                        {details.email}
                      </span>
                    )}
                  </ReviewRow>
                  <ReviewRow label={t("nationality")}>
                    {details.nationality === "OTHER" ? details.otherNationality : details.nationality ? t(`nationalities.${details.nationality}`) : ""}
                  </ReviewRow>
                  <ReviewRow label={t("preferredLang")}>{details.preferredLang === "ar" ? t("langAr") : t("langEn")}</ReviewRow>
                  {offersBeds && details.bedPreference && <ReviewRow label={t("bedPreference")}>{bedLabel(details.bedPreference, locale)}</ReviewRow>}
                  {details.specialRequests && <ReviewRow label={t("specialRequests")}>{details.specialRequests}</ReviewRow>}
                </dl>
                <button type="button" onClick={() => setStep(1)} className="g-link mt-5">
                  {t("editDetails")}
                </button>

                {addons.length > 0 && (
                  <div className="mt-12">
                    <AddonPicker addons={addons} nights={nights} selection={addonSel} onChange={updateAddon} errors={addonErrors} />
                  </div>
                )}

                {!soldOut && (
                  <section className="mt-12" aria-labelledby={`${uid}-price`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                      <h3 id={`${uid}-price`} className="g-h4">
                        {t("priceDetails")}
                      </h3>
                      <p className="g-small flex min-h-5 items-center gap-2" aria-live="polite">
                        {quoteStale && (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            {t("loadingQuote")}
                          </>
                        )}
                      </p>
                    </div>
                    <div className="mt-5 min-h-[12rem]" aria-busy={quoteStale}>
                      {/* While a re-quote is pending the last figures stay visible but dimmed, so a stepper click never blanks the table. */}
                      <div className={cn("transition-opacity duration-400", quoteStale && "opacity-40")}>
                        {quoteError && !quoteStale && (
                          <p role="alert" className="g-error mb-4 mt-0">
                            {t(`errors.${quoteError === "unknown" ? "unknown" : "quote_failed"}`)}
                          </p>
                        )}
                        {cleanPromo && quote.promo_valid && <p className="g-note-green mb-4">{t("promoApplied", { code: cleanPromo, pct: n(quote.discount_pct) })}</p>}
                        {cleanPromo && !quote.promo_valid && !quoteError && !quoteStale && <p className="g-note mb-4">{t("promoInvalid", { code: cleanPromo })}</p>}
                        <PriceSummary
                          quote={priceLines}
                          taxes={taxes}
                          locale={locale}
                          stay={{ roomName: room.name, checkIn: query.checkin, checkOut: query.checkout, adults: query.adults, children: query.children }}
                        />
                      </div>
                    </div>
                  </section>
                )}

                <section className="mt-12" aria-labelledby={`${uid}-policy`}>
                  <h3 id={`${uid}-policy`} className="g-h4">
                    {t("cancellationPolicy")}
                  </h3>
                  <p className="g-body mt-3">{cancellationPolicy}</p>
                </section>

                <div className="g-note-green mt-10">
                  <p className="flex items-center gap-2.5 font-semibold">
                    <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {t("payAtHotelTitle")}
                  </p>
                  <p className="mt-1.5 ps-[1.625rem]">{t("payAtHotelBody")}</p>
                </div>

                <div className="mt-8">
                  <label htmlFor={`${uid}-consent`} className="g-tap flex min-h-[46px] cursor-pointer items-start gap-3.5 text-base leading-relaxed text-ink-soft">
                    <input
                      id={`${uid}-consent`}
                      name="consent"
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => {
                        setConsent(e.target.checked);
                        if (e.target.checked) setConsentError(false);
                      }}
                      aria-invalid={consentError}
                      aria-describedby={consentError ? `${uid}-consent-error` : undefined}
                      className="g-check"
                    />
                    <span>
                      {t("consent")}{" "}
                      <Link href="/policies" target="_blank" className="g-inline">
                        {t("policiesLink")}
                      </Link>
                    </span>
                  </label>
                  {consentError && (
                    <p id={`${uid}-consent-error`} role="alert" className="g-error ms-5">
                      {t("validation.consent")}
                    </p>
                  )}
                  <div className="mt-5 flex items-start gap-3.5 text-base leading-relaxed text-ink-soft">
                    <input
                      id={`${uid}-offers`}
                      name="offers"
                      type="checkbox"
                      checked={offers}
                      onChange={(e) => setOffers(e.target.checked)}
                      aria-describedby={`${uid}-offers-stop`}
                      className="g-check"
                    />
                    <div>
                      <label htmlFor={`${uid}-offers`} className="cursor-pointer">
                        {t("offers")}
                      </label>
                      <p id={`${uid}-offers-stop`} className="g-small mt-1">
                        {t("offersStop")}{" "}
                        <a href="/terms" target="_blank" rel="noopener" className="g-inline">
                          {t("offersTerms")}
                        </a>
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-10 flex flex-col-reverse gap-3 border-t border-ink-line pt-8 sm:flex-row sm:items-center sm:justify-between">
                  <button type="button" onClick={() => setStep(1)} className="g-btn-ghost">
                    <ArrowLeft className="g-arrow-back h-3.5 w-3.5" aria-hidden="true" />
                    {t("back")}
                  </button>
                  <ConfirmButton disabled={quoteStale} bad={missed} label={missed ? tc("tryAgain") : t("confirm")} pendingLabel={t("confirming")} />
                </div>
                <PendingHint text={t("confirmingHint")} onPendingChange={setSubmitting} />
              </form>
            )}
          </div>
        </div>

        {/* Your stay ------------------------------------------------------ */}
        <aside className="lg:sticky lg:top-28 lg:self-start">
          <div className="g-card overflow-hidden">
            <div className="g-frame aspect-[16/10] rounded-none">
              <Image src={room.images[0]} alt={room.name} fill sizes="(min-width: 1024px) 360px, 100vw" className="object-cover" />
            </div>
            <div className="p-6">
              <p className="g-eyebrow-gold">{t("yourStay")}</p>
              <h2 className="g-h4 mt-2">{room.name}</h2>
              <dl className="mt-5 text-sm">
                <AsideRow label={t("dates")}>
                  <span className="block">{formatLongDate(query.checkin, locale)}</span>
                  <span className="g-small block text-xs">{t("checkInFrom", { time: times.check_in })}</span>
                  <span className="mt-1.5 block">{formatLongDate(query.checkout, locale)}</span>
                  <span className="g-small block text-xs">{t("checkOutBy", { time: times.check_out })}</span>
                </AsideRow>
                <AsideRow label={t("nights")}>{tc("nights", { count: nights, n: n(nights) })}</AsideRow>
                {offersBeds && details.bedPreference && <AsideRow label={t("bedPreference")}>{bedLabel(details.bedPreference, locale)}</AsideRow>}
                <AsideRow label={t("guests")}>
                  {tc("adults", { count: query.adults, n: n(query.adults) })}
                  {query.children > 0 && <span className="block">{tc("children", { count: query.children, n: n(query.children) })}</span>}
                </AsideRow>
              </dl>
              {/* On the review step the form carries the full breakdown, so the aside keeps only the total in view. */}
              {!soldOut && (
                <div className="mt-5 border-t border-ink-line pt-5">
                  <PriceSummary quote={priceLines} taxes={taxes} locale={locale} totalOnly={step === 2} />
                </div>
              )}
              <Link href={{ pathname: "/book", query: searchParamsFor(query) }} className="g-link mt-6">
                {t("changeDates")}
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Field({
  id,
  label,
  optional,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  optional?: boolean;
  hint?: string;
  error?: string | false;
  children: React.ReactNode;
}) {
  const tc = useTranslations("common");
  return (
    <div>
      <label htmlFor={id} className="g-label">
        {label}
        {optional && <span className="ms-2 font-normal normal-case tracking-normal text-ink-mute">({tc("optional")})</span>}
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

function ReviewRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5 border-t border-ink-line py-4 sm:grid-cols-[10rem_1fr] sm:gap-6">
      <dt className="g-eyebrow pt-0.5">{label}</dt>
      <dd className="text-base leading-relaxed text-ink">{children}</dd>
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
  // The answer came and this page is still here: the booking did not go through, so nothing opens.
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !pending) disarmOpening();
    was.current = pending;
  }, [pending]);
  return (
    <button type="submit" disabled={disabled && !pending} aria-busy={pending || undefined} data-bad={bad ? "" : undefined} className="g-btn-gold w-full sm:mx-0 sm:w-auto sm:min-w-[19rem]">
      <span aria-live="polite">{pending ? pendingLabel : label}</span>
      <ArrowRight className="g-btn-arrow" strokeWidth={1.7} aria-hidden="true" />
    </button>
  );
}

function PendingHint({ text, onPendingChange }: { text: string; onPendingChange: (pending: boolean) => void }) {
  const { pending } = useFormStatus();
  useEffect(() => {
    onPendingChange(pending);
  }, [pending, onPendingChange]);
  return (
    <p className="g-small mt-3 min-h-5 text-end text-xs" aria-live="polite">
      {pending ? text : ""}
    </p>
  );
}
