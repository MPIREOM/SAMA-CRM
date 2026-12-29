import type { ReviewSettings } from "./types";

// The hotel's ratings on Google and on Booking.com as the guest site may show
// them. The figures are copied by hand into bk_settings.reviews, so each pair
// carries the day it was read and disappears by itself once that day is too
// long ago: an old number is worse than none. The two are never averaged.

export const RATING_MAX_AGE_DAYS = 45;

export interface Rating {
  /** One decimal, as the source shows it: 0 to 5 on Google, 0 to 10 on Booking.com. */
  rating: number;
  count: number;
}

function current(figure: number, max: number, reviews: number, checked: string, today: string): Rating | null {
  const rating = Number(figure);
  const count = Number(reviews);
  const age = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${checked}T00:00:00Z`)) / 86_400_000;
  if (!(rating > 0 && rating <= max) || !Number.isInteger(count) || count < 1) return null;
  if (!(age >= -1 && age <= RATING_MAX_AGE_DAYS)) return null;
  return { rating: Math.round(rating * 10) / 10, count };
}

export function currentGoogleRating(reviews: ReviewSettings, today: string): Rating | null {
  return current(reviews.google_rating, 5, reviews.google_count, reviews.google_checked, today);
}

export function currentBookingComScore(reviews: ReviewSettings, today: string): Rating | null {
  return current(reviews.bookingcom_score, 10, reviews.bookingcom_count, reviews.bookingcom_checked, today);
}
