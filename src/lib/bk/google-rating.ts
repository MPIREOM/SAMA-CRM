import type { ReviewSettings } from "./types";

// The hotel's Google rating as the guest site may show it. The figure is
// copied from Google into bk_settings.reviews, so it carries the day it was
// read and disappears by itself once that day is too long ago: an old number
// is worse than none.

export const RATING_MAX_AGE_DAYS = 45;

export interface GoogleRating {
  /** 0 to 5, one decimal, as Google shows it. */
  rating: number;
  count: number;
}

export function currentGoogleRating(reviews: ReviewSettings, today: string): GoogleRating | null {
  const rating = Number(reviews.google_rating);
  const count = Number(reviews.google_count);
  const age = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${reviews.google_checked}T00:00:00Z`)) / 86_400_000;
  if (!(rating > 0 && rating <= 5) || !Number.isInteger(count) || count < 1) return null;
  if (!(age >= -1 && age <= RATING_MAX_AGE_DAYS)) return null;
  return { rating: Math.round(rating * 10) / 10, count };
}
