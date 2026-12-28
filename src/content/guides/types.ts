import type { Locale } from "@/i18n/routing";

/** Buttons at the foot of a page; the page component knows where each one goes. */
export type GuideAction = "book" | "maps" | "whatsapp" | "apex" | "peak" | "rooms" | "things";

export interface GuideText {
  /** What Google shows, whole (no site name is added). */
  metaTitle: string;
  metaDescription: string;
  title: string;
  intro: string;
  /** See src/lib/guides/parse.ts for how it is written. */
  body: string;
}

export interface Guide {
  image: string;
  actions: readonly GuideAction[];
  text: Record<Locale, GuideText>;
}
