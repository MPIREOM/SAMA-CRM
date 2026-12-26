import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { Link, isLocale, type Locale } from "@/i18n/routing";
import { siteCopy, siteImage } from "@/lib/bk/site-content";
import { Reveal } from "@/components/guest/reveal";
import { GroupRequestForm } from "@/components/guest/group-request-form";
import { getSiteContent, safePublicSettings } from "@/components/guest/data";
import { pageMetadata } from "@/components/guest/metadata";

// Groups and companies: who it is for, what the hotel has for them, how a
// group gets up the mountain, and a request form that opens WhatsApp or email.
// No prices here: every group gets its own quotation.
// Rendered per request: settings and photos come from the database and must show at once.
export const dynamic = "force-dynamic";

const WHO = ["tour", "company", "day"] as const;
const HERE = ["meals", "hall", "majlis", "pool", "peak", "outside", "zipline"] as const;
const STEPS = ["ask", "quote", "confirm"] as const;

export async function generateMetadata({ params }: { params: { locale: string } }): Promise<Metadata> {
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  const [t, site] = await Promise.all([getTranslations({ locale, namespace: "meta" }), getSiteContent()]);
  return pageMetadata({ locale, path: "/groups", title: t("groupsTitle"), description: t("groupsDescription"), image: siteImage(site, "groups_hero") });
}

export default async function GroupsPage({ params }: { params: { locale: string } }) {
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  setRequestLocale(locale);
  const [t, settings, site] = await Promise.all([getTranslations("groups"), safePublicSettings(), getSiteContent()]);
  const { contact, times } = settings;

  return (
    <>
      {/* Hero ------------------------------------------------------------- */}
      <section className="relative isolate" data-hero>
        <div className="relative h-[80svh] min-h-[520px] w-full overflow-hidden lg:max-h-[860px]">
          <Image src={siteImage(site, "groups_hero")} alt={t("heroAlt")} fill priority sizes="100vw" className="g-kenburns object-cover object-center" />
          <div className="absolute inset-0 bg-gradient-to-t from-ink/80 via-ink/30 to-ink/20" aria-hidden="true" />
          <div className="g-container relative flex h-full flex-col justify-end pb-14 sm:pb-20">
            <p className="g-eyebrow g-fade-up text-gold-300" style={{ "--g-delay": "200ms" } as React.CSSProperties}>
              {t("eyebrow")}
            </p>
            <h1 className="g-h1 g-fade-up mt-5 max-w-3xl text-paper [text-wrap:balance]" style={{ "--g-delay": "350ms" } as React.CSSProperties}>
              {t("title")}
            </h1>
            <p className="g-fade-up mt-6 max-w-xl text-base leading-relaxed text-paper/85 sm:text-lg" style={{ "--g-delay": "550ms" } as React.CSSProperties}>
              {siteCopy(site, "groups_intro", locale) ?? t("intro")}
            </p>
            <div className="g-fade-up mt-8" style={{ "--g-delay": "700ms" } as React.CSSProperties}>
              <a href="#request" className="g-btn-gold">
                {t("cta")}
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Who it is for ----------------------------------------------------- */}
      <section className="g-container g-section grid gap-12 md:grid-cols-3 md:gap-8 lg:gap-12">
        {WHO.map((key, i) => (
          <Reveal key={key} delay={i * 120}>
            <div className="g-frame g-zoom relative aspect-[4/3]">
              <Image src={siteImage(site, `groups_${key}`)} alt="" fill sizes="(min-width: 768px) 33vw, 100vw" className="object-cover" />
            </div>
            <h2 className="g-h3 mt-6">{t(`who.${key}.title`)}</h2>
            <p className="g-body mt-3">{t(`who.${key}.body`)}</p>
          </Reveal>
        ))}
      </section>

      {/* What is here ------------------------------------------------------ */}
      <section className="bg-paper-200">
        <div className="g-container g-section grid gap-12 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
          <Reveal>
            <p className="g-eyebrow-gold">{t("hereEyebrow")}</p>
            <h2 className="g-h2 mt-4 [text-wrap:balance]">{t("hereTitle")}</h2>
          </Reveal>
          <Reveal delay={120}>
            <dl className="border-b border-ink-line">
              {HERE.map((key) => (
                <div key={key} className="grid gap-1 border-t border-ink-line py-5 sm:grid-cols-[11rem_1fr] sm:gap-6">
                  <dt className="g-display text-xl">{t(`here.${key}.name`)}</dt>
                  <dd className="g-body">{t(`here.${key}.body`)}</dd>
                </div>
              ))}
            </dl>
          </Reveal>
        </div>
      </section>

      {/* How it works + the road up ---------------------------------------- */}
      <section className="g-container g-section grid gap-14 lg:grid-cols-2 lg:gap-20">
        <Reveal>
          <h2 className="g-h2">{t("stepsTitle")}</h2>
          <ol className="mt-8 border-b border-ink-line">
            {STEPS.map((key, i) => (
              <li key={key} className="grid grid-cols-[3rem_1fr] gap-4 border-t border-ink-line py-5">
                <span className="g-ordinal" dir="ltr" aria-hidden="true">
                  {`0${i + 1}`}
                </span>
                <p className="g-body">{t(`steps.${key}`)}</p>
              </li>
            ))}
          </ol>
        </Reveal>
        <Reveal delay={120}>
          <h2 className="g-h2">{t("roadTitle")}</h2>
          <div className="g-body g-prose mt-6">
            <p>{t("roadBody")}</p>
            <p>{t("times", { checkIn: times.check_in, checkOut: times.check_out })}</p>
          </div>
        </Reveal>
      </section>

      {/* Request ----------------------------------------------------------- */}
      <section id="request" className="scroll-mt-24 bg-paper-200">
        <div className="g-container g-section grid gap-12 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
          <Reveal>
            <p className="g-eyebrow-gold">{t("form.eyebrow")}</p>
            <h2 className="g-h2 mt-4 [text-wrap:balance]">{t("form.title")}</h2>
            <p className="g-body mt-5 max-w-md">{t("form.intro")}</p>
            <Link href={{ pathname: "/", hash: "availability" }} className="g-link mt-8">
              {t("form.fewRooms")}
              <ArrowRight className="g-arrow h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Reveal>
          <GroupRequestForm whatsapp={contact.whatsapp} email={contact.email} />
        </div>
      </section>
    </>
  );
}
