"use client";

import { useTranslations } from "next-intl";

// The first visit to /book, while the rooms are looked up: the page's own title
// and an empty search bar, with the same thin gold line that runs when a guest
// changes the dates. No grey blocks (owner, 29 Dec 2026). Scoped to this route
// group so /book/[slug] can redirect / 404 with real status codes.
export default function BookLoading() {
  const t = useTranslations("search");
  const tw = useTranslations("widget");
  return (
    <div className="g-page min-h-screen pb-24 sm:pb-32" aria-busy="true">
      <div className="g-container">
        <p className="g-eyebrow-gold">{t("eyebrow")}</p>
        <h1 className="g-h1 mt-5">{t("title")}</h1>
        <div className="g-card mt-8 h-[17.25rem] sm:mt-10 sm:h-[12rem] lg:h-[5.75rem]" aria-hidden="true" />
        <div className="relative mt-14 border-t border-ink-line pt-10 sm:mt-16">
          <span className="g-glide is-on" aria-hidden="true" />
          <p role="status" className="g-body">
            {tw("searching")}
          </p>
        </div>
      </div>
    </div>
  );
}
