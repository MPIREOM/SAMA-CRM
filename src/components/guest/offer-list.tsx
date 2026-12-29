import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { Link, type Locale } from "@/i18n/routing";
import { getRoomTypes } from "@/lib/bk/catalogue";
import { getOffers } from "@/lib/bk/settings";
import { currentOffers, firstStay } from "@/lib/booking-engine/offers";
import { formatRate, localizeRoom } from "./lib";
import { offerWords } from "./offer-text";
import { searchParamsFor } from "./schemas";

// The hotel's own offers on /whats-on. Staff set them on /offers; each comes
// off by itself after its last day. No offers, no section.

export async function OfferList({ locale, today }: { locale: Locale; today: string }) {
  const offers = currentOffers((await getOffers()).list, today);
  if (offers.length === 0) return null;
  const [t, tc, rooms] = await Promise.all([getTranslations("offers"), getTranslations("common"), getRoomTypes().catch(() => [])]);
  return (
    <section aria-labelledby="offers" className="mt-12 scroll-mt-28 sm:mt-16">
      <h2 id="offers" className="g-h3 scroll-mt-28">
        {t("title")}
      </h2>
      <ul className="mt-7 space-y-6">
        {offers.map((o) => {
          const words = offerWords(o, locale, t, tc);
          const priced = rooms.filter((rt) => rt.slug in o.prices);
          return (
            <li key={o.id} id={`offer-${o.id}`} className="g-card scroll-mt-28 p-6 sm:p-9" data-testid="offer">
              <div className="grid gap-7 md:grid-cols-[1fr_17rem] md:gap-10">
                <div>
                  <h3 className="g-h4">{words.title}</h3>
                  <p className="g-price mt-3 text-2xl">{words.price}</p>
                  <p className="g-small mt-1">{t("inAll")}</p>
                  {words.text && <p className="g-body mt-4 whitespace-pre-line">{words.text}</p>}
                  <p className="g-small mt-4">
                    {words.stay}
                    <br />
                    {words.until}
                  </p>
                </div>
                {priced.length > 1 && (
                  <ul className="self-start border-b border-ink-line text-sm">
                    {priced.map((rt) => (
                      <li key={rt.slug} className="flex items-baseline justify-between gap-4 border-t border-ink-line py-3">
                        <span className="text-ink-soft">{localizeRoom(rt, locale).name}</span>
                        <span dir="ltr" className="shrink-0 font-semibold tabular-nums text-ink">
                          {tc("omrAmount", { amount: formatRate(o.prices[rt.slug]) })}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <Link href={{ pathname: "/book", query: searchParamsFor({ ...firstStay(o, today), adults: 2, children: 0 }) }} className="g-btn-gold mt-7" rel="nofollow">
                {t("rooms")}
                <ArrowRight className="g-btn-arrow" strokeWidth={1.7} aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
