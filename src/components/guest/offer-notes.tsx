import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { Link, type Locale } from "@/i18n/routing";
import type { Party, RoomPick } from "@/lib/booking-engine/groups";
import { firstStay, lastArrival, type Offer } from "@/lib/booking-engine/offers";
import { addDays } from "@/lib/booking-engine/pricing";
import { offerWords, plainDay } from "./offer-text";
import { searchParamsFor, type SearchQuery } from "./schemas";

// The offers of today over the room list (/book): whether the prices below
// already have it, or the dates that do.

export async function OfferNotes({
  offers,
  applied,
  query,
  picks,
  next,
  locale,
  today,
  maxAdvanceDays,
}: {
  offers: Offer[];
  /** For each room the guest can book now: the id of the offer in its price, or "". */
  applied: string[];
  query: SearchQuery;
  picks: RoomPick[];
  next: Party[];
  locale: Locale;
  today: string;
  maxAdvanceDays: number;
}) {
  if (offers.length === 0) return null;
  const [t, tc] = await Promise.all([getTranslations("offers"), getTranslations("common")]);
  return (
    <ul className="mt-8 space-y-3" data-testid="offer-notes">
      {offers.map((o) => {
        const words = offerWords(o, locale, t, tc);
        const has = applied.filter((id) => id === o.id).length;
        // The guest's own arrival where the offer takes it, otherwise its first days.
        const own = query.checkin >= o.stay_from && query.checkin <= lastArrival(o);
        const stay = own ? { checkin: query.checkin, checkout: addDays(query.checkin, o.nights) } : firstStay(o, today);
        const same = stay.checkin === query.checkin && stay.checkout === query.checkout;
        return (
          <li key={o.id} className={has > 0 ? "g-note-green" : "g-note-gold"}>
            <p className="font-semibold">
              {words.title} · {words.price}
            </p>
            {has > 0 ? (
              <p>{t(has === applied.length ? "inPrices" : "someRooms")}</p>
            ) : (
              <>
                <p>
                  {t("inAll")}. {words.stay}. {words.until}.
                </p>
                {!same && stay.checkin <= addDays(today, maxAdvanceDays) && (
                  <Link href={{ pathname: "/book", query: searchParamsFor({ ...query, ...stay }, picks, next) }} className="g-link mt-2">
                    {t("otherDates", { from: plainDay(stay.checkin, locale), to: plainDay(stay.checkout, locale) })}
                    <ArrowRight className="g-arrow h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
