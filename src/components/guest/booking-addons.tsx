import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import { EXTRA_BED_SLUG, isPerRoom } from "@/lib/booking-engine/extra-bed";
import { formatOmr } from "@/lib/booking-engine/pricing";
import { TRANSFER_NOT_INCLUDED, TRANSFER_WAY_NAMES, joinTransfers, transferWay } from "@/lib/booking-engine/transfers";
import { cn } from "@/lib/utils";
import {
  TRANSFER_DOWN_SLUG,
  TRANSFER_UP_SLUG,
  addonUnitKey,
  asAddonStatus,
  formatRate,
  localizeAddon,
  n,
  type BookingAddonRow,
} from "./lib";

// "Your add-ons" on the confirmation and manage pages: what was requested,
// how many, the guest's note and where the request stands. Transfers restate
// the checkpoint instruction so nobody drives a 2WD up the mountain. "Paid at
// the hotel" is already on the price panel's add-on subtotal, so it is not
// repeated here. In a booking of several rooms the same meal in several rooms is
// one entry with the rooms named.

export async function BookingAddons({ rooms, locale, className }: { rooms: AddonRoom[]; locale: Locale; className?: string }) {
  const [t, tc] = await Promise.all([getTranslations("addons"), getTranslations("common")]);
  const entries = joinSame(rooms);
  if (entries.length === 0) return null;

  return (
    <section className={cn("g-card p-6 sm:p-8", className)} aria-labelledby="booking-addons">
      <h2 id="booking-addons" className="g-h3">
        {t("yourAddons")}
      </h2>
      <p className="g-body mt-2">{t("yourAddonsHint")}</p>
      <ul className="mt-6 border-b border-ink-line">
        {entries.map(({ row, back, nights, roomNos, total }) => {
          const status = asAddonStatus(row.status);
          const addon = row.addon ? localizeAddon(row.addon, locale) : null;
          const name = back ? TRANSFER_WAY_NAMES.both[locale] : (addon?.name ?? row.addon_id);
          const oneWay = back ? null : transferWay(addon?.slug);
          const unitPrice = Number(row.unit_price_omr) + Number(back?.unit_price_omr ?? 0);
          const cancelled = status === "cancelled";
          // Breakfast that is in an offer's price (migration 0032).
          const included = unitPrice === 0;
          const qty = Number(row.quantity);
          const counted = t("priceLine", { name, qty: n(qty) });
          const nightsText = tc("nights", { count: nights, n: n(nights) });
          const bed = addon?.slug === EXTRA_BED_SLUG;
          const span = rooms.length > 1 && !bed ? t("roomsNights", { rooms: tc("rooms", { count: roomNos.length, n: n(roomNos.length) }), nights: nightsText }) : nightsText;
          const label = addon?.unit === "per_night" ? t("priceLineNights", { name: qty > 1 ? counted : name, nights: span }) : counted;
          return (
            <li key={row.id} className={cn("border-t border-ink-line py-5", cancelled && "opacity-60")}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                <p className="font-semibold text-ink">{label}</p>
                <p dir={included ? undefined : "ltr"} className="g-price text-lg">
                  {included ? t("included") : tc("omrAmount", { amount: formatOmr(total) })}
                </p>
              </div>
              {addon && !included && (
                <p className="g-small mt-0.5 text-xs tabular-nums">
                  {tc("omrAmount", { amount: formatRate(unitPrice) })} {t(`unit.${addonUnitKey(addon.unit, addon.kind, addon.slug)}`)}
                  {row.taxable && ` · ${t("beforeTaxes")}`}
                </p>
              )}
              {addon && isPerRoom(addon) && (roomNos.length < rooms.length || (bed && rooms.length > 1)) && (
                <p className="g-small mt-0.5 text-xs">{t("forRooms", { count: roomNos.length, list: roomNos.map(n).join(locale === "ar" ? "، " : ", ") })}</p>
              )}
              {addon?.kind === "meal" && addon.tagline && <p className="g-body mt-2">{addon.tagline}</p>}
              {[row, back].map(
                (r, i) =>
                  r?.note && (
                    <p key={r.id} className="mt-3 text-sm leading-relaxed text-ink-soft">
                      <span className="font-semibold text-ink">{back ? t(i === 0 ? "car.noteUp" : "car.noteDown") : t("noteLabel")}:</span> {r.note}
                    </p>
                  )
              )}
              {/* Nothing to wait for: "Requested" would sound as if it could be refused. */}
              {!(included && status === "requested") && <p className={cn("mt-3 text-xs font-semibold", statusClass(status))}>{t(`status.${status}`)}</p>}
              {!cancelled && addon?.slug === TRANSFER_UP_SLUG && <p className="g-body mt-3">{t("transferUpInstruction")}</p>}
              {!cancelled && (back || addon?.slug === TRANSFER_DOWN_SLUG) && <p className="g-body mt-3">{t("transferDownInstruction")}</p>}
              {!cancelled && oneWay && <p className="mt-3 text-sm font-semibold leading-relaxed text-ink">{TRANSFER_NOT_INCLUDED[oneWay][locale]}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export interface AddonRoom {
  addons?: BookingAddonRow[];
  nights: number | null;
  group_no?: number | null;
}

interface Entry {
  row: BookingAddonRow;
  /** The drive back down, when `row` is the car up and both ways are booked. */
  back?: BookingAddonRow;
  nights: number;
  roomNos: number[];
  total: number;
}

/** The same extra, asked for in several rooms and equally far along, as one entry; so is a car both ways. */
function joinSame(rooms: AddonRoom[]): Entry[] {
  const out = new Map<string, Entry>();
  rooms.forEach((room, i) => {
    for (const row of room.addons ?? []) {
      const nights = Number(room.nights);
      const no = Number(room.group_no ?? i + 1);
      const key = row.addon && isPerRoom(row.addon) && row.addon.slug !== EXTRA_BED_SLUG ? [row.addon_id, Number(row.unit_price_omr) === 0, row.status, row.quantity, nights, row.note ?? ""].join("|") : row.id;
      const seen = out.get(key);
      if (seen) out.set(key, { ...seen, roomNos: [...seen.roomNos, no], total: seen.total + Number(row.total_omr) });
      else out.set(key, { row, nights, roomNos: [no], total: Number(row.total_omr) });
    }
  });
  return joinTransfers(
    Array.from(out.values()),
    (e) => e.row.addon?.slug,
    (up, down) => Number(up.row.quantity) === Number(down.row.quantity) && up.row.status === down.row.status,
    (up, down) => ({ ...up, back: down.row, total: up.total + down.total })
  );
}

function statusClass(status: ReturnType<typeof asAddonStatus>): string {
  switch (status) {
    case "confirmed":
    case "done":
      return "text-jabal-800";
    case "cancelled":
      return "text-ink-mute";
    default:
      return "text-gold-700";
  }
}
