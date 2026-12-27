import "server-only";

import { appOrigin } from "@/lib/app-url";
import { cache } from "react";
import { getPublicSettings, getSiteSettings, SETTINGS_DEFAULTS } from "@/lib/bk/settings";
import type { PublicSettings } from "@/lib/bk/types";
import { getAddons } from "@/lib/bk/catalogue";
import { extraBedOf, type ExtraBed } from "@/lib/booking-engine/extra-bed";
import { SITE_DEFAULTS, type SiteSettings } from "@/lib/bk/site-content";
import { logger } from "@/lib/logger";

// Server-side helpers for guest pages.

/**
 * Public settings with a safe fallback: the site chrome (header, footer,
 * contact details) must never crash on a transient database error. Pages that
 * need live data (availability, quotes) still call getPublicSettings directly.
 */
export const safePublicSettings = cache(async (): Promise<PublicSettings> => {
  try {
    return await getPublicSettings();
  } catch (err) {
    logger.warn("guest.settings", "falling back to default settings", {
      error: err instanceof Error ? err.message : String(err),
    });
    const { times, cancellation, contact, booking, taxes, reviews, hotel } = SETTINGS_DEFAULTS;
    return { times, cancellation, contact, booking, taxes, reviews, hotel };
  }
});

/** What the room and policy pages say about an extra bed. Never throws: without the catalogue it reads "on request". */
export const getExtraBed = cache(async (): Promise<ExtraBed> => {
  const { booking } = await safePublicSettings();
  try {
    return extraBedOf(await getAddons(), booking.extra_bed_omr);
  } catch (err) {
    logger.warn("guest.extra_bed", "add-ons unavailable", { error: err instanceof Error ? err.message : String(err) });
    return { price: booking.extra_bed_omr, bookable: false, max: 1 };
  }
});

/**
 * Owner-managed website content (photo slots, hero copy, section toggles).
 * Never throws: a missing service key or a transient error yields the
 * built-in defaults, so every page still renders.
 */
export const getSiteContent = cache(async (): Promise<SiteSettings> => {
  try {
    return await getSiteSettings();
  } catch (err) {
    logger.warn("guest.site", "falling back to default site content", {
      error: err instanceof Error ? err.message : String(err),
    });
    return SITE_DEFAULTS;
  }
});

export function siteUrl(): string {
  return appOrigin();
}
