import { getTranslations } from "next-intl/server";
import { Star } from "lucide-react";
import { currentBookingComScore, currentGoogleRating } from "@/lib/bk/google-rating";
import { muscatToday } from "@/lib/booking-engine/dates";
import { cn } from "@/lib/utils";
import { safePublicSettings } from "./data";
import { n } from "./lib";

// "4.4 ★★★★☆ 932 Google reviews" and, under it, "8.6 out of 10 921 Booking.com
// reviews". Each line leaves by itself when its figure is missing or out of date.

export async function HotelRatings({ className }: { className?: string }) {
  const { reviews } = await safePublicSettings();
  const today = muscatToday();
  if (!currentGoogleRating(reviews, today) && !currentBookingComScore(reviews, today)) return null;
  return (
    <div className={cn("flex w-fit flex-col items-start", className)}>
      <GoogleRating />
      <BookingComScore />
    </div>
  );
}

// Words only and no link: a guest here is about to book directly, and the
// hotel pays commission on every booking made over there. The middle column is
// as wide as Google's five stars, so the two lines read as one small table.
async function BookingComScore() {
  const [t, settings] = await Promise.all([getTranslations("reviews"), safePublicSettings()]);
  const score = currentBookingComScore(settings.reviews, muscatToday());
  if (!score) return null;
  return (
    <p className="inline-flex items-center gap-2.5 pb-2 text-sm text-ink-soft">
      <span className="g-price text-2xl leading-none">{score.rating.toFixed(1)}</span>{" "}
      <span className="min-w-20 whitespace-nowrap">{t("outOfTen")}</span>
      <span className="sr-only">{" · "}</span>
      <span>{t("bookingComCount", { count: score.count, n: n(score.count) })}</span>
    </p>
  );
}

// Opens the hotel on Google Maps, where the reviews are.
async function GoogleRating() {
  const [t, settings] = await Promise.all([getTranslations("reviews"), safePublicSettings()]);
  const google = currentGoogleRating(settings.reviews, muscatToday());
  if (!google) return null;
  const rating = google.rating.toFixed(1);
  const stars = [0, 1, 2, 3, 4];
  return (
    <a
      href={settings.contact.maps_link}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("label", { rating, n: n(google.count) })}
      className="g-focus group inline-flex min-h-11 items-center gap-2.5 rounded-sm text-sm text-ink-soft"
    >
      <span className="g-price text-2xl leading-none" aria-hidden="true">
        {rating}
      </span>
      {/* Search engines read the text without the gaps: this keeps 4.4 and 932 apart. */}
      <span className="sr-only" aria-hidden="true">
        {" / 5 · "}
      </span>
      <span className="relative inline-flex" dir="ltr" aria-hidden="true">
        {stars.map((i) => (
          <Star key={i} className="h-4 w-4 shrink-0 fill-ink/15 text-transparent" />
        ))}
        <span className="absolute inset-y-0 left-0 flex overflow-hidden" style={{ width: `${(google.rating / 5) * 100}%` }}>
          {stars.map((i) => (
            <Star key={i} className="h-4 w-4 shrink-0 fill-gold-500 text-transparent" />
          ))}
        </span>
      </span>
      <span className="underline decoration-gold-500 decoration-1 underline-offset-[5px] transition-colors duration-300 group-hover:decoration-ink" aria-hidden="true">
        {t("count", { count: google.count, n: n(google.count) })}
      </span>
    </a>
  );
}
