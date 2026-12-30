import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Link, isLocale, type Locale } from "@/i18n/routing";
import { GUIDES, TRAVEL_SLUGS, type GuideSlug, type TravelSlug } from "@/content/guides";
import type { GuideAction } from "@/content/guides/types";
import { getAddons } from "@/lib/bk/catalogue";
import { faqJsonLd, parseGuide, parseInline, type GuideBlock, type GuideValues } from "@/lib/guides/parse";
import { logger } from "@/lib/logger";
import { getExtraBed, safePublicSettings, siteUrl } from "./data";
import { JsonLd } from "./json-ld";
import { TRANSFER_DOWN_SLUG, TRANSFER_UP_SLUG, formatRate, localizeAddon, n, pct, prettyPhone, waLink } from "./lib";
import { pageMetadata } from "./metadata";
import { Reveal } from "./reveal";

// One traveller page (/getting-here, /families …): questions with short
// answers, which people read and search engines and AI tools quote. The words
// are in src/content/guides; prices, times and percentages come from the
// staff site, like everywhere else.

type PageProps = { params: { locale: string } };

const ZIPLINE_SITE = "https://www.apexzipline.com";
/** Keeps "+968 …" in one piece inside Arabic text. */
const ltr = (text: string) => `\u2066${text}\u2069`;

export function guideMetadata(slug: GuideSlug) {
  return async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const locale: Locale = isLocale(params.locale) ? params.locale : "en";
    const text = GUIDES[slug].text[locale];
    const meta = pageMetadata({ locale, path: `/${slug}`, title: text.metaTitle, description: text.metaDescription, image: GUIDES[slug].image });
    return { ...meta, title: { absolute: text.metaTitle } };
  };
}

async function guideValues(locale: Locale): Promise<GuideValues> {
  const [tc, settings, bed] = await Promise.all([getTranslations("common"), safePublicSettings(), getExtraBed()]);
  const omr = (value: number) => tc("omrAmount", { amount: formatRate(value) });
  const { times, cancellation, booking, taxes, contact } = settings;
  const values: GuideValues = {
    checkIn: times.check_in,
    checkOut: times.check_out,
    cancelHours: n(cancellation.hours_before),
    childAge: n(booking.child_free_under),
    service: taxes.service_charge_enabled ? pct(taxes.service_charge_pct) : undefined,
    tourism: taxes.tourism_fee_enabled ? pct(taxes.tourism_fee_pct) : undefined,
    municipality: taxes.municipality_fee_enabled ? pct(taxes.municipality_fee_pct) : undefined,
    vat: taxes.vat_enabled ? pct(taxes.vat_pct) : undefined,
    bedMax: bed.bookable ? n(bed.max) : undefined,
    bedPrice: omr(bed.price),
    whatsapp: `[${ltr(prettyPhone(contact.whatsapp))}](${waLink(contact.whatsapp)})`,
    phone: ltr(prettyPhone(contact.phone)),
    email: `[${contact.email}](mailto:${contact.email})`,
  };
  try {
    const addons = (await getAddons()).map((a) => localizeAddon(a, locale));
    const find = (slug: string) => addons.find((a) => a.slug === slug);
    for (const slug of ["breakfast", "lunch", "dinner"]) {
      const meal = find(slug);
      if (!meal) continue;
      values[`${slug}Price`] = omr(meal.price);
      values[`${slug}Time`] = meal.tagline;
    }
    const up = find(TRANSFER_UP_SLUG);
    const down = find(TRANSFER_DOWN_SLUG);
    if (up && down) {
      values.transferPrice = omr(up.price);
      values.transferBoth = omr(up.price + down.price);
      values.transferGuests = n(typeof up.details.max_guests_per_car === "number" ? up.details.max_guests_per_car : 4);
    }
  } catch (err) {
    logger.warn("guest.guide", "add-ons unavailable", { error: err instanceof Error ? err.message : String(err) });
  }
  return values;
}

/** One line of text with its bold words and links. */
export function Inline({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((part, i) => {
        if (part.type === "bold")
          return (
            <strong key={i} className="font-semibold text-ink">
              {part.text}
            </strong>
          );
        if (part.type === "text") return <span key={i}>{part.text}</span>;
        if (part.href.startsWith("/"))
          return (
            <Link key={i} href={part.href} className="g-inline">
              {part.text}
            </Link>
          );
        return (
          <a key={i} href={part.href} className="g-inline" {...(part.href.startsWith("https://") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
            {part.text}
          </a>
        );
      })}
    </>
  );
}

export function Block({ block }: { block: GuideBlock }) {
  if (block.type === "p")
    return (
      <p className="g-body">
        <Inline text={block.text} />
      </p>
    );
  if (block.type === "ul")
    return (
      <ul className="space-y-2.5">
        {block.items.map((item, i) => (
          <li key={i} className="flex gap-4">
            <span className="mt-[0.75em] h-1 w-1 shrink-0 rounded-full bg-gold-500" aria-hidden="true" />
            <p className="g-body">
              <Inline text={item} />
            </p>
          </li>
        ))}
      </ul>
    );
  if (block.type === "ol")
    return (
      <ol className="space-y-2.5">
        {block.items.map((item, i) => (
          <li key={i} className="flex gap-4">
            <span className="g-ordinal w-5 shrink-0 pt-1" aria-hidden="true">
              {n(i + 1)}
            </span>
            <p className="g-body">
              <Inline text={item} />
            </p>
          </li>
        ))}
      </ol>
    );
  // On a phone every row is a small card, so nothing scrolls sideways.
  return (
    <table className="block w-full text-start sm:table">
      <thead className="sr-only sm:not-sr-only sm:table-header-group">
        <tr>
          {block.head.map((cell) => (
            <th key={cell} scope="col" className="g-small pb-3 pe-6 text-start font-semibold">
              {cell}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="block sm:table-row-group">
        {block.rows.map((row) => (
          <tr key={row[0]} className="block border-t border-ink-line py-4 sm:table-row sm:py-0">
            {row.map((cell, i) =>
              i === 0 ? (
                <th key={i} scope="row" className="block pb-1 text-start font-semibold text-ink sm:table-cell sm:py-3.5 sm:pe-6 sm:align-top">
                  {cell}
                </th>
              ) : (
                <td key={i} className="g-body block sm:table-cell sm:py-3 sm:pe-6 sm:align-top">
                  {i < row.length - 1 && (
                    <span className="me-2 text-ink-mute sm:hidden" aria-hidden="true">
                      {block.head[i]}
                    </span>
                  )}
                  {cell}
                </td>
              )
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const ARTICLE = "grid gap-3 border-t border-ink-line py-8 md:grid-cols-[17rem_1fr] md:gap-10";

export async function GuidePage({ slug, locale: rawLocale }: { slug: GuideSlug; locale: string }) {
  const locale: Locale = isLocale(rawLocale) ? rawLocale : "en";
  setRequestLocale(locale);
  const [t, tChat, settings, values] = await Promise.all([getTranslations("guides"), getTranslations("chat"), safePublicSettings(), guideValues(locale)]);
  const guide = GUIDES[slug];
  const text = guide.text[locale];
  const groups = parseGuide(text.body, values);

  const action = (key: GuideAction, first: boolean) => {
    const className = first ? "g-btn-gold" : "g-link";
    const label = t(`actions.${key}`);
    const inside = {
      book: { pathname: "/", hash: "availability" },
      rooms: { pathname: "/rooms" },
      peak: { pathname: "/the-peak" },
      things: { pathname: "/things-to-do" },
    } as const;
    if (key === "maps" || key === "whatsapp" || key === "apex") {
      const href = key === "maps" ? settings.contact.maps_link : key === "whatsapp" ? waLink(settings.contact.whatsapp, tChat("hello")) : ZIPLINE_SITE;
      return (
        <a key={key} href={href} target="_blank" rel="noopener noreferrer" className={className}>
          {label}
          <ArrowUpRight className="g-arrow-ext h-3.5 w-3.5" aria-hidden="true" />
        </a>
      );
    }
    return (
      <Link key={key} href={inside[key]} className={className}>
        {label}
        {!first && <ArrowRight className="g-arrow h-3.5 w-3.5" aria-hidden="true" />}
      </Link>
    );
  };

  const breadcrumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: t("home"), item: `${siteUrl()}/${locale}` },
      { "@type": "ListItem", position: 2, name: text.title, item: `${siteUrl()}/${locale}/${slug}` },
    ],
  };

  return (
    <div className="g-page">
      <JsonLd data={faqJsonLd(groups, locale)} />
      <JsonLd data={breadcrumbs} />
      <section className="g-container pb-24 sm:pb-32">
        <div className="mx-auto max-w-4xl">
          <Reveal>
            <p className="g-eyebrow-gold">{t("eyebrow")}</p>
            <h1 className="g-h1 mt-5 [text-wrap:balance]">{text.title}</h1>
            <p className="g-lead mt-6 max-w-2xl">{text.intro}</p>
          </Reveal>

          <Reveal delay={150} className="g-frame mt-12 aspect-[16/9] sm:mt-16 sm:aspect-[5/2]">
            <Image src={guide.image} alt="" fill priority sizes="(min-width: 1024px) 896px, 100vw" className="object-cover" />
          </Reveal>

          {groups.map((group, g) => {
            // Under a group heading the questions are one level down.
            const Question = group.title ? "h3" : "h2";
            return (
              <div key={g} className="mt-14 sm:mt-20">
                {group.title && <h2 className="g-h3 mb-7">{group.title}</h2>}
                <div className="border-b border-ink-line">
                  {group.items.map((item) => (
                    <article key={item.question} className={ARTICLE}>
                      <Question className="g-h4">{item.question}</Question>
                      <div className="space-y-4">
                        {item.blocks.map((block, i) => (
                          <Block key={i} block={block} />
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            );
          })}

          <div className="mt-12 flex flex-wrap items-center gap-x-8 gap-y-5">{guide.actions.map((key, i) => action(key, i === 0))}</div>

          <nav aria-labelledby="guide-more" className="mt-20 sm:mt-28">
            <h2 id="guide-more" className="g-h3">
              {t("moreTitle")}
            </h2>
            <GuideLinks current={slug} className="mt-7" />
          </nav>
        </div>
      </section>
    </div>
  );
}

/** The traveller pages as a hairline list: at the foot of each one and on the home page. */
export async function GuideLinks({ current, className }: { current?: TravelSlug; className?: string }) {
  const t = await getTranslations("guides");
  return (
    <ul className={`border-b border-ink-line ${className ?? ""}`}>
      {TRAVEL_SLUGS.filter((slug) => slug !== current).map((slug) => (
        <li key={slug} className="border-t border-ink-line">
          <Link href={`/${slug}`} className="g-focus group flex items-center justify-between gap-6 rounded-sm py-5">
            <span className="grid gap-1 sm:grid-cols-[13rem_1fr] sm:items-baseline sm:gap-6">
              <span className="g-display text-xl">{t(`names.${slug}`)}</span>
              <span className="g-small">{t(`hints.${slug}`)}</span>
            </span>
            <ArrowRight className="g-arrow h-4 w-4 shrink-0 text-gold-700" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
