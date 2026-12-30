import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isLocale, type Locale } from "@/i18n/routing";
import { META_HEADING, PRIVACY } from "@/content/privacy";
import { parseGuide } from "@/lib/guides/parse";
import { safePublicSettings } from "@/components/guest/data";
import { Block } from "@/components/guest/guide-page";
import { prettyPhone, waLink } from "@/components/guest/lib";
import { MetaChoice } from "@/components/guest/meta-consent";
import { pageMetadata } from "@/components/guest/metadata";
import { Reveal } from "@/components/guest/reveal";

// Privacy — the words live in content/privacy.ts; the address and the number
// come from settings.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: { locale: string } }): Promise<Metadata> {
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  const t = await getTranslations({ locale, namespace: "meta" });
  return pageMetadata({ locale, path: "/privacy", title: t("privacyTitle"), description: t("privacyDescription") });
}

export default async function PrivacyPage({ params }: { params: { locale: string } }) {
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  setRequestLocale(locale);
  const [t, { contact }] = await Promise.all([getTranslations("footer"), safePublicSettings()]);
  const text = PRIVACY[locale];
  const items = parseGuide(text.body, {
    email: `[${contact.email}](mailto:${contact.email})`,
    // Kept in one piece, left to right, inside Arabic text.
    whatsapp: `[\u2066${prettyPhone(contact.whatsapp).replace(/ /g, "\u00a0")}\u2069](${waLink(contact.whatsapp)})`,
  }).flatMap((g) => g.items);

  return (
    <div className="g-page">
      <section className="g-container pb-24 sm:pb-32">
        <div className="mx-auto max-w-4xl">
          <Reveal>
            <h1 className="g-h1">{t("privacy")}</h1>
            <p className="g-lead mt-6 max-w-2xl">{text.intro}</p>
          </Reveal>
          <div className="mt-12 border-b border-ink-line sm:mt-16">
            {items.map((item) => (
              <article key={item.question} id={item.question === META_HEADING[locale] ? "ads" : undefined} className="grid scroll-mt-28 gap-3 border-t border-ink-line py-8 md:grid-cols-[17rem_1fr] md:gap-10">
                <h2 className="g-h4">{item.question}</h2>
                <div className="space-y-4">
                  {item.blocks.map((block, i) => (
                    <Block key={i} block={block} />
                  ))}
                  {item.question === META_HEADING[locale] && <MetaChoice />}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
