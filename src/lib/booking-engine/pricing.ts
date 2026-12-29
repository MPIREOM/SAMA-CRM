// Pricing math — TypeScript mirror of the Postgres functions bk_effective_rate,
// bk_nightly_rates and bk_quote (supabase/migrations/0005_booking_engine.sql).
// The database is the source of truth for every stored booking; this mirror
// powers instant UI previews and the unit tests that pin the rules down.
//
// Money is OMR with 3 decimals (baisa). Every intermediate value is rounded
// to 3 dp exactly like `round(x, 3)` in Postgres (half away from zero). The
// final total is then rounded to a whole rial (owner, 25 Dec 2026); the tax
// lines stay exact and the difference is shown as its own "Rounding" line.

export interface TaxSettings {
  service_charge_pct: number;
  service_charge_enabled: boolean;
  tourism_fee_pct: number;
  tourism_fee_enabled: boolean;
  /** On the same base as the tourism fee. Off until staff (or the go-live step of 0024) switch it on. */
  municipality_fee_pct: number;
  municipality_fee_enabled: boolean;
  vat_pct: number;
  vat_enabled: boolean;
  /** VAT base = room + service charge + tourism fee + municipality fee when true. */
  vat_on_fees: boolean;
}

export const DEFAULT_TAXES: TaxSettings = {
  service_charge_pct: 8,
  service_charge_enabled: true,
  tourism_fee_pct: 4,
  tourism_fee_enabled: true,
  municipality_fee_pct: 5,
  municipality_fee_enabled: false,
  vat_pct: 5,
  vat_enabled: true,
  vat_on_fees: true,
};

export interface RatePlanLike {
  room_type_id: string | null;
  start_date: string; // YYYY-MM-DD inclusive
  end_date: string; // YYYY-MM-DD inclusive
  rate_omr: number | null;
  adjust_pct: number | null;
  min_stay: number;
  days_of_week: number[] | null; // 0=Sun … 6=Sat
  priority: number;
  is_active: boolean;
  created_at?: string;
}

export interface NightlyRate {
  date: string;
  rate: number;
}

/** One add-on line as priced (mirror of the `addons` entries bk_quote returns). */
export interface AddonLineInput {
  quantity: number;
  unit_price: number;
  /** per_night add-ons multiply by the number of nights. */
  unit?: "per_person" | "per_car" | "per_booking" | "per_night";
  /** true → joins the taxable base (service charge, tourism and municipality fee, VAT apply). */
  taxable: boolean;
}

export interface AddonLine extends AddonLineInput {
  total: number;
}

export interface Quote {
  nights: number;
  nightly: NightlyRate[];
  room_subtotal: number;
  discount_pct: number;
  discount: number;
  addons: AddonLine[];
  addons_total: number;
  service_charge: number;
  tourism_fee: number;
  /** 0 on bookings made before the fee was charged. */
  municipality_fee: number;
  vat: number;
  /** total − the sum of the lines above it (between −0.5 and 0.5). */
  rounding: number;
  /** What the guest pays: a whole rial. */
  total: number;
}

/** Line total for one add-on — mirror of the SQL: per_night × nights, otherwise × quantity. */
export function addonLineTotal(line: AddonLineInput, nights: number): number {
  const units = line.unit === "per_night" ? line.quantity * nights : line.quantity;
  return roundOmr(line.unit_price * units);
}

/** Postgres-compatible round(x, 3): half away from zero. */
export function roundOmr(value: number): number {
  const factor = 1000;
  const sign = value < 0 ? -1 : 1;
  const abs = Math.abs(value);
  // Nudge by a tiny epsilon to counter binary float artefacts (e.g. 1.0005 → 1.000499…).
  return (sign * Math.round(abs * factor + 1e-9)) / factor;
}

/** The final price in whole rials — mirror of `round(x, 0)` in bk_quote. */
export function roundTotal(value: number): number {
  const baisa = roundOmr(value);
  return baisa < 0 ? -Math.round(-baisa) : Math.round(baisa);
}

/** A final price: "180". Bookings made before totals were rounded keep their baisa ("49.392"). */
export function formatTotal(value: number): string {
  const total = roundOmr(value);
  return Number.isInteger(total) ? String(total) : formatOmr(total);
}

/** The money columns a total is made of. */
export interface TotalParts {
  room_subtotal: number;
  discount: number;
  addons_total: number;
  service_charge: number;
  tourism_fee: number;
  /** 0 on bookings made before the fee was charged. */
  municipality_fee: number;
  vat: number;
  total: number;
}

/**
 * The "Rounding" line of a price breakdown: what was added to (or taken off)
 * the exact sum to reach the whole-rial total. 0 for bookings made before
 * totals were rounded, and for anything too large to be rounding.
 */
export function roundingOf(p: TotalParts): number {
  const diff = roundOmr(p.total - (p.room_subtotal - p.discount + p.addons_total + p.service_charge + p.tourism_fee + p.municipality_fee + p.vat));
  return Math.abs(diff) <= 0.5 ? diff : 0;
}

/** The one "Taxes and fees" line guests see: every tax line plus the rounding, so room + this = total. */
export function taxesAndFees(q: { service_charge: number; tourism_fee: number; municipality_fee: number; vat: number; rounding?: number }): number {
  return roundOmr(q.service_charge + q.tourism_fee + q.municipality_fee + q.vat + (q.rounding ?? 0));
}

/** One money format for lines that are read together: whole rials when all of them are whole, otherwise 3 dp. */
export function lineFormat(values: number[]): (value: number) => string {
  return values.every((v) => Number.isInteger(roundOmr(v))) ? (v) => String(roundOmr(v)) : formatOmr;
}

/** The price per night of a stay in whole rials, and whether the nights differ (then it is an average). */
export function nightlyPrice(nightly: { rate: number }[]): { amount: number; varies: boolean } | null {
  if (nightly.length === 0) return null;
  const sum = nightly.reduce((s, night) => s + night.rate, 0);
  return { amount: roundTotal(sum / nightly.length), varies: nightly.some((night) => night.rate !== nightly[0].rate) };
}

/** Same, from the columns of a stored booking. */
export function bookingRounding(b: {
  room_subtotal_omr: number;
  discount_omr: number;
  addons_omr: number;
  service_charge_omr: number;
  tourism_fee_omr: number;
  municipality_fee_omr: number;
  vat_omr: number;
  total_omr: number;
}): number {
  return roundingOf({
    room_subtotal: Number(b.room_subtotal_omr),
    discount: Number(b.discount_omr),
    addons_total: Number(b.addons_omr),
    service_charge: Number(b.service_charge_omr),
    tourism_fee: Number(b.tourism_fee_omr),
    municipality_fee: Number(b.municipality_fee_omr ?? 0),
    vat: Number(b.vat_omr),
    total: Number(b.total_omr),
  });
}

/**
 * The tax settings that apply when a stored booking is priced again. A guest
 * who booked before the municipality fee was charged keeps a price without it,
 * also after staff change the dates or the add-ons.
 */
export function taxesOfBooking(taxes: TaxSettings, b: { municipality_fee_omr: number; service_charge_omr: number; tourism_fee_omr: number; vat_omr: number }): TaxSettings {
  const taxed = Number(b.service_charge_omr) > 0 || Number(b.tourism_fee_omr) > 0 || Number(b.vat_omr) > 0;
  return taxed && Number(b.municipality_fee_omr ?? 0) === 0 ? { ...taxes, municipality_fee_enabled: false } : taxes;
}

/** Format OMR with 3 decimals, e.g. 165.11 → "165.110". */
export function formatOmr(value: number): string {
  return roundOmr(value).toFixed(3);
}

/** Add n days to a YYYY-MM-DD string using pure UTC date math. */
export function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Calendar nights between two YYYY-MM-DD dates (0 when invalid/negative). */
export function nightsBetween(checkIn: string, checkOut: string): number {
  const a = Date.parse(`${checkIn}T00:00:00Z`);
  const b = Date.parse(`${checkOut}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

/** 0 = Sunday … 6 = Saturday, same as Postgres extract(dow). */
export function dayOfWeek(dateStr: string): number {
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay();
}

/** Every date in [checkIn, checkOut). */
export function nightsOf(checkIn: string, checkOut: string): string[] {
  const out: string[] = [];
  const n = nightsBetween(checkIn, checkOut);
  for (let i = 0; i < n; i++) out.push(addDays(checkIn, i));
  return out;
}

/** The winning rate plan for a room type on one date (mirrors the SQL ORDER BY). */
export function winningPlan(
  plans: RatePlanLike[],
  roomTypeId: string,
  date: string
): RatePlanLike | null {
  const dow = dayOfWeek(date);
  const matching = plans.filter(
    (p) =>
      p.is_active &&
      (p.room_type_id === roomTypeId || p.room_type_id === null) &&
      date >= p.start_date &&
      date <= p.end_date &&
      (p.days_of_week === null || p.days_of_week.includes(dow))
  );
  if (matching.length === 0) return null;
  matching.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const aSpecific = a.room_type_id !== null ? 1 : 0;
    const bSpecific = b.room_type_id !== null ? 1 : 0;
    if (bSpecific !== aSpecific) return bSpecific - aSpecific;
    return (b.created_at ?? "").localeCompare(a.created_at ?? "");
  });
  return matching[0];
}

export function effectiveRate(
  baseRate: number,
  plans: RatePlanLike[],
  roomTypeId: string,
  date: string
): number {
  const plan = winningPlan(plans, roomTypeId, date);
  if (!plan) return roundOmr(baseRate);
  if (plan.rate_omr !== null) return roundOmr(plan.rate_omr);
  return roundOmr(baseRate * (1 + (plan.adjust_pct ?? 0) / 100));
}

export function minStay(plans: RatePlanLike[], roomTypeId: string, checkIn: string): number {
  return winningPlan(plans, roomTypeId, checkIn)?.min_stay ?? 1;
}

export function nightlyRates(
  baseRate: number,
  plans: RatePlanLike[],
  roomTypeId: string,
  checkIn: string,
  checkOut: string
): NightlyRate[] {
  return nightsOf(checkIn, checkOut).map((date) => ({
    date,
    rate: effectiveRate(baseRate, plans, roomTypeId, date),
  }));
}

/** Itemised totals from nightly rates — identical to bk_quote. */
export function quoteFromNightly(
  nightly: NightlyRate[],
  taxes: TaxSettings = DEFAULT_TAXES,
  discountPct = 0,
  addonInputs: AddonLineInput[] = [],
  /** An amount off the room price first (an offer, see offers.ts); the percentage then counts on what is left. */
  amountOff = 0
): Quote {
  const subtotal = roundOmr(nightly.reduce((s, n) => s + n.rate, 0));
  const discount = roundOmr(amountOff + (discountPct > 0 ? roundOmr(((subtotal - amountOff) * discountPct) / 100) : 0));
  const addons: AddonLine[] = addonInputs
    .filter((a) => a.quantity > 0)
    .map((a) => ({ ...a, total: addonLineTotal(a, nightly.length) }));
  const addonsTaxable = roundOmr(addons.filter((a) => a.taxable).reduce((s, a) => s + a.total, 0));
  const addonsUntaxed = roundOmr(addons.filter((a) => !a.taxable).reduce((s, a) => s + a.total, 0));
  const taxable = subtotal - discount + addonsTaxable;
  const service = taxes.service_charge_enabled
    ? roundOmr((taxable * taxes.service_charge_pct) / 100)
    : 0;
  const tourism = taxes.tourism_fee_enabled
    ? roundOmr((taxable * taxes.tourism_fee_pct) / 100)
    : 0;
  const municipality = taxes.municipality_fee_enabled
    ? roundOmr((taxable * taxes.municipality_fee_pct) / 100)
    : 0;
  let vat = 0;
  if (taxes.vat_enabled) {
    const base = taxes.vat_on_fees ? taxable + service + tourism + municipality : taxable;
    vat = roundOmr((base * taxes.vat_pct) / 100);
  }
  const exact = roundOmr(taxable + service + tourism + municipality + vat + addonsUntaxed);
  const total = roundTotal(exact);
  return {
    nights: nightly.length,
    nightly,
    room_subtotal: subtotal,
    discount_pct: discountPct,
    discount,
    addons,
    addons_total: roundOmr(addonsTaxable + addonsUntaxed),
    service_charge: service,
    tourism_fee: tourism,
    municipality_fee: municipality,
    vat,
    rounding: roundOmr(total - exact),
    total,
  };
}

export function quote(
  baseRate: number,
  plans: RatePlanLike[],
  roomTypeId: string,
  checkIn: string,
  checkOut: string,
  taxes: TaxSettings = DEFAULT_TAXES,
  discountPct = 0,
  addons: AddonLineInput[] = []
): Quote {
  return quoteFromNightly(
    nightlyRates(baseRate, plans, roomTypeId, checkIn, checkOut),
    taxes,
    discountPct,
    addons
  );
}

/** Overlap rule used everywhere: existing.check_in < new.check_out && existing.check_out > new.check_in. */
export function overlaps(
  aIn: string,
  aOut: string,
  bIn: string,
  bOut: string
): boolean {
  return aIn < bOut && aOut > bIn;
}
