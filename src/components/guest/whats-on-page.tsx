import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Link, type Locale } from "@/i18n/routing";
import { EVENTS, SEASONS, WHATS_ON_TEXT, type Season } from "@/content/whats-on";
import { formatShortDate, muscatToday } from "@/lib/booking-engine/dates";
import { currentEvents, monthsOf, sortSeasons, weekendIn } from "@/lib/whats-on/calendar";
import { safePublicSettings, siteUrl } from "./data";
import { GuideLinks, Inline } from "./guide-page";
import { JsonLd } from "./json-ld";
import { waLink } from "./lib";
import { OfferList } from "./offer-list";
import { Reveal } from "./reveal";
import { searchParamsFor } from "./schemas";

// /whats-on: the season that is on, the ones to come and the events on the
// mountain. Words and dates are in src/content/whats-on.ts; today's date
// decides what shows, so a season moves on and an event comes off by itself.

const ROW = "grid scroll-mt-28 gap-6 border-t border-ink-line py-8 sm:grid-cols-[11rem_1fr] sm:gap-10";

export async function WhatsOnPage({ locale, today = muscatToday() }: { locale: Locale; today?: string }) {
  const [t, tGuides, tChat, settings] = await Promise.all([getTranslations("whatsOn"), getTranslations("guides"), getTranslations("chat"), safePublicSettings()]);
  const text = WHATS_ON_TEXT[locale];
  const { now, next } = sortSeasons(SEASONS, today);
  const events = currentEvents(EVENTS, today);
  const month = Number(today.slice(5, 7));

  // "Thu 15 Apr" inside a sentence: without the comma a date has on its own.
  const day = (date: string) => formatShortDate(date, locale).replace(/[,،]/, "");
  const rooms = (season: Season) => {
    const stay = weekendIn(season, today, settings.booking.max_advance_days);
    if (!stay) return null;
    return (
      <Link href={{ pathname: "/book", query: searchParamsFor({ ...stay, adults: 2, children: 0 }) }} className="g-link" rel="nofollow">
        {t("rooms", { from: day(stay.checkin), to: day(stay.checkout) })}
        <ArrowRight className="g-arrow h-3.5 w-3.5" aria-hidden="true" />
      </Link>
    );
  };

  const breadcrumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: tGuides("home"), item: `${siteUrl()}/${locale}` },
      { "@type": "ListItem", position: 2, name: text.title, item: `${siteUrl()}/${locale}/whats-on` },
    ],
  };

  return (
    <div className="g-page">
      <JsonLd data={breadcrumbs} />
      <section className="g-container pb-24 sm:pb-32">
        <div className="mx-auto max-w-4xl">
          <Reveal>
            <p className="g-eyebrow-gold">{tGuides("eyebrow")}</p>
            <h1 className="g-h1 mt-5 [text-wrap:balance]">{text.title}</h1>
            <p className="g-lead mt-6 max-w-2xl">{text.intro}</p>
          </Reveal>

          <OfferList locale={locale} today={today} />

          {/* On now ------------------------------------------------------- */}
          {now.length > 0 && (
            <section aria-labelledby="on-now" className="mt-12 sm:mt-16">
              <h2 id="on-now" className="g-h3">
                {t("nowTitle")}
              </h2>
              <div className="mt-7 space-y-12 sm:space-y-16">
                {now.map((season, i) => (
                  <article key={season.key} id={season.key} className="scroll-mt-28">
                    <Reveal delay={150} className="g-frame aspect-[4/3] sm:aspect-[5/2]">
                      <Image src={season.image} alt={season.text[locale].alt} fill priority={i === 0} sizes="(min-width: 1024px) 896px, 100vw" className="object-cover" />
                    </Reveal>
                    <div className="mt-7 grid gap-4 md:grid-cols-[17rem_1fr] md:gap-10">
                      <div>
                        <h3 className="g-h4">{season.text[locale].title}</h3>
                        <p className="g-small mt-2">{season.text[locale].when}</p>
                      </div>
                      <div>
                        <p className="g-body">
                          <Inline text={season.text[locale].body} />
                        </p>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-5">
                <Link href={{ pathname: "/", hash: "availability" }} className="g-btn-gold">
                  {tGuides("actions.book")}
                </Link>
                <a href={waLink(settings.contact.whatsapp, tChat("hello"))} target="_blank" rel="noopener noreferrer" className="g-link">
                  {tGuides("actions.whatsapp")}
                  <ArrowUpRight className="g-arrow-ext h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </section>
          )}

          {/* The year ------------------------------------------------------ */}
          <section aria-labelledby="the-year" className="mt-20 sm:mt-28">
            <h2 id="the-year" className="g-h3">
              {t("yearTitle")}
            </h2>
            <p className="g-small mt-2">{t("yearHint")}</p>
            <ul className="mt-7 border-b border-ink-line">
              {SEASONS.map((season) => {
                const on = monthsOf(season);
                return (
                  <li key={season.key} className="border-t border-ink-line">
                    <a href={`#${season.key}`} className="g-focus group grid items-center gap-3 rounded-sm py-4 sm:grid-cols-[17rem_1fr] sm:gap-10">
                      <span className="font-semibold text-ink transition-colors duration-300 group-hover:text-gold-800">
                        {season.text[locale].title}
                        <span className="sr-only">: {season.text[locale].when}</span>
                      </span>
                      <span className="grid grid-cols-12 gap-1" aria-hidden="true">
                        {t("months")
                          .split(" ")
                          .map((label, i) => (
                            <span
                              key={i}
                              className={`grid h-7 place-items-center rounded-full text-xs tabular-nums ${on.includes(i + 1) ? "bg-gold-200 font-semibold text-ink" : "text-ink-mute"} ${i + 1 === month ? "ring-1 ring-inset ring-gold-700" : ""}`}
                            >
                              {label}
                            </span>
                          ))}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Coming up ----------------------------------------------------- */}
          <section aria-labelledby="coming-up" className="mt-20 sm:mt-28">
            <h2 id="coming-up" className="g-h3 mb-7">
              {t("nextTitle")}
            </h2>
            <div className="border-b border-ink-line">
              {next.map((season) => (
                <article key={season.key} id={season.key} className={ROW}>
                  <div className="g-frame aspect-[16/9] sm:aspect-square">
                    <Image src={season.image} alt={season.text[locale].alt} fill sizes="(min-width: 640px) 176px, 100vw" className="object-cover" />
                  </div>
                  <div>
                    <p className="g-eyebrow-gold">{season.text[locale].when}</p>
                    <h3 className="g-h4 mt-3">{season.text[locale].title}</h3>
                    <p className="g-body mb-4 mt-3">
                      <Inline text={season.text[locale].body} />
                    </p>
                    {rooms(season)}
                  </div>
                </article>
              ))}
            </div>
          </section>

          {/* Events -------------------------------------------------------- */}
          {events.length > 0 && (
            <section aria-labelledby="events" className="mt-20 sm:mt-28">
              <h2 id="events" className="g-h3 mb-7">
                {t("eventsTitle")}
              </h2>
              <ul className="border-b border-ink-line">
                {events.map((event) => (
                  <li key={event.key} className="grid gap-3 border-t border-ink-line py-7 md:grid-cols-[17rem_1fr] md:gap-10">
                    <div>
                      <h3 className="g-h4">{event.text[locale].title}</h3>
                      <p className="g-small mt-2">{event.text[locale].when}</p>
                    </div>
                    <div>
                      <p className="g-body">{event.text[locale].body}</p>
                      {!event.announced && <p className="g-small mt-2">{t("unannounced", { year: event.until.slice(0, 4) })}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* On any day ---------------------------------------------------- */}
          <section aria-labelledby="any-day" className="mt-20 sm:mt-28">
            <h2 id="any-day" className="g-h3">
              {t("everyDayTitle")}
            </h2>
            <ul className="mt-7 border-b border-ink-line">
              {(
                [
                  ["peak", "/the-peak"],
                  ["zipline", "/apex-zipline"],
                  ["walk", "/things-to-do"],
                ] as const
              ).map(([key, href]) => (
                <li key={key} className="border-t border-ink-line">
                  <Link href={href} className="g-focus group flex items-center justify-between gap-6 rounded-sm py-5">
                    <span className="grid gap-1 sm:grid-cols-[13rem_1fr] sm:items-baseline sm:gap-6">
                      <span className="g-display text-xl">{t(`everyDay.${key}.name`)}</span>
                      <span className="g-small">{t(`everyDay.${key}.hint`)}</span>
                    </span>
                    <ArrowRight className="g-arrow h-4 w-4 shrink-0 text-gold-700" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          {/* Good to know -------------------------------------------------- */}
          <section aria-labelledby="good-to-know" className="mt-20 sm:mt-28">
            <h2 id="good-to-know" className="g-h3">
              {t("notesTitle")}
            </h2>
            <ul className="mt-7 space-y-4">
              {text.notes.map((note) => (
                <li key={note} className="g-body">
                  <Inline text={note} />
                </li>
              ))}
            </ul>
          </section>

          <nav aria-labelledby="guide-more" className="mt-20 sm:mt-28">
            <h2 id="guide-more" className="g-h3">
              {tGuides("moreTitle")}
            </h2>
            <GuideLinks current="whats-on" className="mt-7" />
          </nav>
        </div>
      </section>
    </div>
  );
}
