import { families } from "./families";
import { gettingHere } from "./getting-here";
import { questions } from "./questions";
import { thingsToDo } from "./things-to-do";
import type { Guide } from "./types";
import { whenToVisit } from "./when-to-visit";

// The traveller pages, in the order they are listed on the site. The key is
// the address: /en/getting-here, /ar/getting-here …
export const GUIDES = {
  "getting-here": gettingHere,
  families,
  "things-to-do": thingsToDo,
  "when-to-visit": whenToVisit,
  questions,
} as const satisfies Record<string, Guide>;

export type GuideSlug = keyof typeof GUIDES;
export const GUIDE_SLUGS = Object.keys(GUIDES) as GuideSlug[];

/** Every page in the "Plan your trip" lists: What's on (src/content/whats-on.ts), then the pages above. */
export const TRAVEL_SLUGS = ["whats-on", ...GUIDE_SLUGS] as const;
export type TravelSlug = (typeof TRAVEL_SLUGS)[number];
