import { asBedType, bedLabel } from "@/lib/booking-engine/beds";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import type { Locale } from "@/i18n/routing";
import type { BookingWithRelations } from "@/lib/bk/bookings";
import type { PublicSettings } from "@/lib/bk/types";
import { formatLongDate } from "@/lib/booking-engine/dates";
import { discountName, offerOfBooking } from "@/lib/booking-engine/offers";
import { countedRooms, isLiveRoom, moneyOf, roomsOf, sumMoney } from "@/lib/booking-engine/groups";
import { cn } from "@/lib/utils";
import { PriceSummary } from "./price-summary";
import { groupBookingAddonLines, localizeRoom, n } from "./lib";

// Booking summary card shared by the confirmation and manage pages: a wide
// photo band, then the stay as a hairline list beside the price details.

export async function BookingDetails({ booking, settings, locale }: { booking: BookingWithRelations; settings: PublicSettings; locale: Locale }) {
  const [t, tc] = await Promise.all([getTranslations("confirmation"), getTranslations("common")]);
  // Several rooms booked together: one card, a line for each room, one price
  // for the rooms that are still booked.
  const all = roomsOf(booking);
  const several = all.length > 1;
  const counted = countedRooms(booking);
  const [lead] = counted;
  const nameOf = (b: BookingWithRelations) => (b.room_type ? localizeRoom(b.room_type, locale).name : b.room_type_id);
  const room = lead.room_type ? localizeRoom(lead.room_type, locale) : null;
  const nights = lead.nights ?? nightlyOf(lead).length;
  const bed = asBedType(lead.bed_preference);
  const money = sumMoney(counted.map(moneyOf));
  const guestsOf = (b: BookingWithRelations) =>
    [tc("adults", { count: b.adults, n: n(b.adults) }), b.children > 0 ? tc("children", { count: b.children, n: n(b.children) }) : null]
      .filter(Boolean)
      .join(locale === "ar" ? "، " : ", ");

  return (
    <div className="g-card overflow-hidden">
      {room && (
        <div className="g-frame aspect-[16/9] rounded-none sm:aspect-[21/9]">
          <Image src={room.images[0]} alt={room.name} fill sizes="(min-width: 1024px) 896px, 100vw" className="object-cover" />
        </div>
      )}
      <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <dl className="p-6 sm:p-8">
          {several ? (
            <Row label={t("rooms")} first>
              <ul className="space-y-4" data-testid="booking-rooms">
                {all.map((b) => {
                  const off = !isLiveRoom(b);
                  const layout = asBedType(b.bed_preference);
                  // Staff can move one room to other dates: that room then says its own.
                  const moved = b.check_in !== lead.check_in || b.check_out !== lead.check_out;
                  return (
                    <li key={b.id}>
                      <span className={cn("g-h4 block", off && "text-ink-mute line-through decoration-1")}>{nameOf(b)}</span>
                      <span className="g-small block">
                        {off
                          ? t("statusCancelled")
                          : [t("roomNo", { n: n(Number(b.group_no ?? 1)) }), guestsOf(b), layout ? bedLabel(layout, locale) : null].filter(Boolean).join(" · ")}
                      </span>
                      {!off && moved && (
                        <span className="g-small block">
                          {formatLongDate(b.check_in, locale)} – {formatLongDate(b.check_out, locale)}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Row>
          ) : (
            <Row label={t("room")} first>
              <span className="g-h4">{room?.name ?? booking.room_type_id}</span>
            </Row>
          )}
          {!several && bed && <Row label={t("beds")}>{bedLabel(bed, locale)}</Row>}
          <Row label={t("checkIn")}>
            {formatLongDate(lead.check_in, locale)}
            <span className="g-small block text-xs">{t("fromTime", { time: settings.times.check_in })}</span>
          </Row>
          <Row label={t("checkOut")}>
            {formatLongDate(lead.check_out, locale)}
            <span className="g-small block text-xs">{t("byTime", { time: settings.times.check_out })}</span>
          </Row>
          <Row label={t("nights")}>{tc("nights", { count: nights, n: n(nights) })}</Row>
          {!several && (
            <Row label={t("guests")}>
              {tc("adults", { count: booking.adults, n: n(booking.adults) })}
              {booking.children > 0 && <span className="block">{tc("children", { count: booking.children, n: n(booking.children) })}</span>}
            </Row>
          )}
          <Row label={t("guest")}>{booking.guest_name}</Row>
          {booking.special_requests && (
            <Row label={t("specialRequests")}>
              <span className="whitespace-pre-line text-ink-soft">{booking.special_requests}</span>
            </Row>
          )}
        </dl>
        <div className="border-t border-ink-line bg-paper-100 p-6 md:border-s md:border-t-0 sm:p-8 md:p-6">
          <h2 className="g-eyebrow">{t("priceDetails")}</h2>
          <div className="mt-5">
            <PriceSummary
              quote={{
                ...money,
                nightly: nightlyOf(lead),
                discount_pct: money.room_subtotal > 0 ? Math.round((money.discount / money.room_subtotal) * 100) : 0,
                discount_name: counted.some((b) => b.offer) ? discountName(counted.map((b) => offerOfBooking(b.offer)), counted.find((b) => b.promo_code)?.promo_code, locale) : undefined,
                addons: groupBookingAddonLines(counted, locale),
                ...(several ? { rooms: counted.map((b) => ({ name: nameOf(b), amount: Number(b.room_subtotal_omr), nightly: nightlyOf(b) })) } : {}),
              }}
              taxes={settings.taxes}
              locale={locale}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function nightlyOf(b: BookingWithRelations): { date: string; rate: number }[] {
  if (!Array.isArray(b.nightly_rates)) return [];
  return (b.nightly_rates as unknown[]).flatMap((x) => {
    if (x && typeof x === "object" && "date" in x && "rate" in x) {
      const o = x as { date: unknown; rate: unknown };
      return typeof o.date === "string" ? [{ date: o.date, rate: Number(o.rate) }] : [];
    }
    return [];
  });
}

function Row({ label, first, children }: { label: string; first?: boolean; children: React.ReactNode }) {
  return (
    <div className={first ? "grid gap-1.5 pb-4 sm:grid-cols-[8.5rem_1fr] sm:gap-6" : "grid gap-1.5 border-t border-ink-line py-4 sm:grid-cols-[8.5rem_1fr] sm:gap-6"}>
      <dt className="g-eyebrow pt-0.5">{label}</dt>
      <dd className="text-base leading-relaxed text-ink">{children}</dd>
    </div>
  );
}
