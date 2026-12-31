import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";
import type { Locale } from "@/i18n/routing";
import { formatLongDate } from "@/lib/booking-engine/dates";
import { formatOmr, formatTotal, lineFormat, nightlyPrice, taxesAndFees, type Quote, type TaxSettings } from "@/lib/booking-engine/pricing";
import { cn } from "@/lib/utils";
import { n, pct, type AddonPriceLine } from "./lib";

// How guests read a price (owner, 25 Dec): the room, one "Taxes and fees"
// line, the total. The lines with an arrow open what is behind them — the rate of
// each night, and every tax line exactly, with the rounding that makes the
// total a whole rial. Works in server and client components (useTranslations is
// isomorphic; <details> needs no script). Tax percentages come from settings so
// labels stay honest. Taxable add-ons (meals, transfers) sit above the taxes
// that count them; untaxed ones follow with their own "paid at the hotel"
// subtotal.

export interface PriceLines {
  nightly: { date: string; rate: number }[];
  room_subtotal: number;
  discount_pct?: number;
  discount?: number;
  /** What the discount is: the offer's name, with the code where both count. Without it the line gives the percentage. */
  discount_name?: string;
  service_charge: number;
  tourism_fee: number;
  municipality_fee: number;
  vat: number;
  /** Whole-rial rounding of the total (0 or absent = no line). */
  rounding?: number;
  total: number;
  addons?: AddonPriceLine[];
  /** Several rooms in one booking: a line for each, that opens its nights. */
  rooms?: { name: string; amount: number; nightly: { date: string; rate: number }[] }[];
}

export interface PriceStay {
  roomName: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
}

export function PriceSummary({
  quote,
  taxes,
  locale,
  className,
  stay,
  totalOnly = false,
}: {
  quote: PriceLines;
  taxes: TaxSettings;
  locale: Locale;
  className?: string;
  /** Names the room, dates and guests inside a box of its own — where nothing beside it already does. */
  stay?: PriceStay;
  /** Just the total line — for a sticky aside that sits beside the full breakdown. */
  totalOnly?: boolean;
}) {
  const t = useTranslations("search");
  const ta = useTranslations("addons");
  const tc = useTranslations("common");
  const discount = quote.discount ?? 0;
  const discountPct = quote.discount_pct ?? 0;
  const addons = quote.addons ?? [];
  const taxed = addons.filter((a) => a.taxable);
  const untaxed = addons.filter((a) => !a.taxable);
  const untaxedTotal = untaxed.reduce((s, a) => s + a.total, 0);
  // "APEX Zipline × 2"; per-night lines (meals) name the nights: "Breakfast · 2 nights".
  const addonLabel = (a: AddonPriceLine) => {
    const counted = ta("priceLine", { name: a.name, qty: n(a.quantity) });
    if (!a.nights) return counted;
    const nights = tc("nights", { count: a.nights, n: n(a.nights) });
    const span = a.rooms ? ta("roomsNights", { rooms: tc("rooms", { count: a.rooms, n: n(a.rooms) }), nights }) : nights;
    return ta("priceLineNights", { name: a.quantity > 1 ? counted : a.name, nights: span });
  };

  if (totalOnly) return <TotalLine total={quote.total} className={className} />;

  const allTaxes = taxesAndFees(quote);
  // The closed lines are read as one sum, so they share one format: "130 + 23 = 153".
  const money = lineFormat([quote.room_subtotal, discount, allTaxes, untaxedTotal, ...addons.map((a) => a.total), ...(quote.rooms ?? []).map((r) => r.amount)]);
  const nightMoney = lineFormat([...quote.nightly, ...(quote.rooms ?? []).flatMap((r) => r.nightly)].map((night) => night.rate));
  const hasTaxes = allTaxes !== 0 || taxes.service_charge_enabled || taxes.tourism_fee_enabled || taxes.vat_enabled;

  return (
    <div className={cn("text-sm text-ink-soft", className)}>
      <div className={cn("space-y-4", stay && "rounded-[26px] border border-ink-line p-5 sm:p-6")}>
        {quote.rooms ? (
          <div className="space-y-5">
            {quote.rooms.map((room, i) => (
              <OpenLine key={i} label={room.name} hint={t("nightlyBreakdown")} amount={money(room.amount)} testId="price-room">
                {room.nightly.map((night) => (
                  <Row key={night.date} label={formatLongDate(night.date, locale)} amount={nightMoney(night.rate)} muted />
                ))}
              </OpenLine>
            ))}
          </div>
        ) : (
          <div>
            <Row
              label={stay ? stay.roomName : t("roomSubtotal")}
              amount={money(quote.room_subtotal)}
              labelClassName={stay ? "text-base font-semibold text-ink" : undefined}
              testId="price-room"
            />
            {quote.nightly.length > 0 && (
              <OpenLine label={tc("nights", { count: quote.nightly.length, n: n(quote.nightly.length) })} hint={t("nightlyBreakdown")} testId="price-nights">
                {quote.nightly.map((night) => (
                  <Row key={night.date} label={formatLongDate(night.date, locale)} amount={nightMoney(night.rate)} muted />
                ))}
              </OpenLine>
            )}
          </div>
        )}

        {(discount > 0 || taxed.length > 0) && (
          <div className="space-y-2">
            {discount > 0 && <Row label={quote.discount_name || t("discount", { pct: pct(discountPct) })} amount={money(discount)} negative accent testId="price-discount" />}
            {taxed.map((a) => (
              <Row key={a.included ? `${a.key}-included` : a.key} label={addonLabel(a)} amount={money(a.total)} text={a.included ? ta("included") : undefined} testId="price-addon" />
            ))}
          </div>
        )}

        {hasTaxes && (
          <OpenLine label={t("taxesAndFees")} amount={money(allTaxes)} testId="price-taxes">
            {(taxes.service_charge_enabled || quote.service_charge > 0) && (
              <Row label={t("serviceCharge", { pct: pct(taxes.service_charge_pct) })} amount={formatOmr(quote.service_charge)} muted />
            )}
            {(taxes.tourism_fee_enabled || quote.tourism_fee > 0) && (
              <Row label={t("tourismFee", { pct: pct(taxes.tourism_fee_pct) })} amount={formatOmr(quote.tourism_fee)} muted />
            )}
            {/* Only when charged: guests who booked before this fee keep a price without it. */}
            {quote.municipality_fee > 0 && (
              <Row label={t("municipalityFee", { pct: pct(taxes.municipality_fee_pct) })} amount={formatOmr(quote.municipality_fee)} muted />
            )}
            {(taxes.vat_enabled || quote.vat > 0) && <Row label={t("vat", { pct: pct(taxes.vat_pct) })} amount={formatOmr(quote.vat)} muted />}
            {!!quote.rounding && (
              <Row label={t("rounding")} amount={formatOmr(Math.abs(quote.rounding))} negative={quote.rounding < 0} muted testId="price-rounding" />
            )}
          </OpenLine>
        )}

        {untaxed.length > 0 && (
          <div className="space-y-2">
            {untaxed.map((a) => (
              <Row key={a.key} label={addonLabel(a)} amount={money(a.total)} testId="price-addon" />
            ))}
            <Row label={ta("subtotal")} amount={money(untaxedTotal)} muted testId="price-addons-subtotal" />
          </div>
        )}

        {stay && (
          <div className="space-y-1">
            <p>
              <span className="whitespace-nowrap">{formatLongDate(stay.checkIn, locale)}</span> –{" "}
              <span className="whitespace-nowrap">{formatLongDate(stay.checkOut, locale)}</span>
            </p>
            <p>{t("guestsSummary", { adults: stay.adults, a: n(stay.adults), children: stay.children, c: n(stay.children) })}</p>
          </div>
        )}
      </div>

      <TotalLine
        total={quote.total}
        hint={hasTaxes ? (addons.length > 0 ? ta("includingAll") : t("includingTaxes")) : undefined}
        className={stay ? "mt-5" : "mt-4 border-t border-ink-line pt-4"}
        large={!!stay}
      />
    </div>
  );
}

/**
 * A room in the search results: the price of a night before taxes, then what
 * the whole stay costs. With an offer both are the offer's, each beside the
 * price the same nights have without it.
 */
export function StayPrice({ quote, before }: { quote: Pick<Quote, "nightly" | "total" | "discount">; before?: Pick<Quote, "total"> }) {
  const t = useTranslations("search");
  const tc = useTranslations("common");
  const usual = nightlyPrice(quote.nightly);
  const off = before && quote.nightly.length > 0 ? quote.discount / quote.nightly.length : 0;
  const night = off > 0 ? nightlyPrice(quote.nightly.map((x) => ({ rate: x.rate - off }))) : usual;
  return (
    <div className="text-sm text-ink-soft">
      {night && (
        <div className="mb-5 border-b border-ink-line pb-5" data-testid="price-night">
          <div className="w-fit" data-keep-clear="">
            <p dir="ltr" className="g-price text-4xl leading-none rtl:text-right">
              {tc("omrAmount", { amount: formatTotal(night.amount) })}
              {before && usual && usual.amount > night.amount && <Before amount={usual.amount} className="ms-3 text-lg" />}
            </p>
            <p className="mt-2.5 font-semibold text-ink rtl:mt-4">{night.varies ? t("perNightAverage") : t("perNight")}</p>
            <p className="mt-0.5 text-ink-mute">{t("excludingTaxes")}</p>
          </div>
        </div>
      )}
      <div data-keep-clear="">
        <TotalLine total={quote.total} before={before?.total} hint={t("includingTaxes")} />
      </div>
    </div>
  );
}

/** The price without the offer, struck through; read out as "without the offer". */
function Before({ amount, className }: { amount: number; className?: string }) {
  const t = useTranslations("offers");
  const tc = useTranslations("common");
  return (
    <span className={cn("font-sans text-sm font-normal tracking-normal text-ink-mute", className)} data-testid="price-before">
      <span className="sr-only">{t("before")} </span>
      <s>{tc("omrAmount", { amount: formatTotal(amount) })}</s>
    </span>
  );
}

function TotalLine({ total, before, hint, large, className }: { total: number; before?: number; hint?: string; large?: boolean; className?: string }) {
  const t = useTranslations("search");
  const tc = useTranslations("common");
  return (
    <div className={cn("text-sm tabular-nums", className)}>
      <p className="flex items-baseline justify-between gap-4">
        <span className={cn("font-semibold text-ink", large && "text-base")}>{t("total")}</span>
        <span dir="ltr" data-testid="price-total" className={cn("g-price shrink-0 text-xl", large && "text-2xl sm:text-3xl")}>
          {before !== undefined && before > total && <Before amount={before} className="me-2.5" />}
          {tc("omrAmount", { amount: formatTotal(total) })}
        </span>
      </p>
      {hint && <p className="mt-1 text-ink-mute">{hint}</p>}
    </div>
  );
}

/** A line that opens the figures behind it; the whole line takes the tap. Native <details>, so it works by tap, keyboard and without script. */
function OpenLine({ label, hint, amount, testId, children }: { label: string; hint?: string; amount?: string; testId?: string; children: React.ReactNode }) {
  const tc = useTranslations("common");
  return (
    <details data-testid={testId}>
      <summary className="g-line -my-2.5 text-ink-soft [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          {label}
          <ChevronDown className="g-line-arrow" strokeWidth={1.7} aria-hidden="true" />
          {hint && <span className="sr-only"> · {hint}</span>}
        </span>
        {amount !== undefined && (
          <span dir="ltr" className="shrink-0 text-ink">
            {tc("omrAmount", { amount })}
          </span>
        )}
      </summary>
      {/* .g-details-body eases the list open (grid rows 0fr → 1fr); the summary stays native. */}
      <div className="g-details-body">
        <div>
          <div className="mt-4 space-y-1.5 border-s border-ink-line ps-4">{children}</div>
        </div>
      </div>
    </details>
  );
}

function Row({
  label,
  amount,
  text,
  negative,
  muted,
  accent,
  labelClassName,
  testId,
}: {
  label: string;
  amount: string;
  /** Said in place of the amount. */
  text?: string;
  negative?: boolean;
  muted?: boolean;
  accent?: boolean;
  labelClassName?: string;
  testId?: string;
}) {
  const tc = useTranslations("common");
  const value = tc("omrAmount", { amount });
  return (
    <p className="flex items-baseline justify-between gap-4 tabular-nums" data-testid={testId}>
      <span className={cn(muted ? "text-ink-mute" : "text-ink-soft", accent && "text-jabal-700", labelClassName)}>{label}</span>
      <span dir={text ? undefined : "ltr"} data-amount="" className={cn("shrink-0", muted ? "text-ink-soft" : "text-ink", accent && "text-jabal-700")}>
        {text ?? (negative ? `− ${value}` : value)}
      </span>
    </p>
  );
}
