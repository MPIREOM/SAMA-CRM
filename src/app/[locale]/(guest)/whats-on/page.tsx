import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { WHATS_ON_TEXT } from "@/content/whats-on";
import { pageMetadata } from "@/components/guest/metadata";
import { WhatsOnPage } from "@/components/guest/whats-on-page";
import { isLocale, type Locale } from "@/i18n/routing";

// Rendered per request: today's date decides which season and events show.
export const dynamic = "force-dynamic";

type PageProps = { params: { locale: string } };

export function generateMetadata({ params }: PageProps): Metadata {
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  const text = WHATS_ON_TEXT[locale];
  const meta = pageMetadata({ locale, path: "/whats-on", title: text.metaTitle, description: text.metaDescription, image: "/images/hotel/terraces.jpg" });
  return { ...meta, title: { absolute: text.metaTitle } };
}

export default function Page({ params }: PageProps) {
  const locale: Locale = isLocale(params.locale) ? params.locale : "en";
  setRequestLocale(locale);
  return <WhatsOnPage locale={locale} />;
}
