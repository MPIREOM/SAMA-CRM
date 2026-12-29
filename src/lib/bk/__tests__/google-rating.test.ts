import { describe, expect, it } from "vitest";
import { currentBookingComScore, currentGoogleRating } from "../google-rating";

const reviews = {
  google: "",
  tripadvisor: "",
  google_rating: 4.4,
  google_count: 932,
  google_checked: "2026-12-25",
  bookingcom_score: 8.6,
  bookingcom_count: 921,
  bookingcom_checked: "2026-12-29",
};

describe("currentGoogleRating", () => {
  it("shows a figure read lately", () => {
    expect(currentGoogleRating(reviews, "2026-12-25")).toEqual({ rating: 4.4, count: 932 });
    expect(currentGoogleRating(reviews, "2027-02-08")).toEqual({ rating: 4.4, count: 932 });
  });
  it("drops a figure nobody has refreshed", () => {
    expect(currentGoogleRating(reviews, "2027-02-09")).toBeNull();
  });
  it("shows nothing for missing or impossible figures", () => {
    expect(currentGoogleRating({ ...reviews, google_rating: 0 }, "2026-12-25")).toBeNull();
    expect(currentGoogleRating({ ...reviews, google_rating: 6 }, "2026-12-25")).toBeNull();
    expect(currentGoogleRating({ ...reviews, google_count: 0 }, "2026-12-25")).toBeNull();
    expect(currentGoogleRating({ ...reviews, google_checked: "" }, "2026-12-25")).toBeNull();
  });
});

describe("currentBookingComScore", () => {
  it("shows the score out of 10, on its own date", () => {
    expect(currentBookingComScore(reviews, "2026-12-29")).toEqual({ rating: 8.6, count: 921 });
    expect(currentBookingComScore(reviews, "2027-02-12")).toEqual({ rating: 8.6, count: 921 });
    expect(currentGoogleRating(reviews, "2027-02-12")).toBeNull();
  });
  it("drops a score nobody has refreshed, and missing or impossible ones", () => {
    expect(currentBookingComScore(reviews, "2027-02-13")).toBeNull();
    expect(currentBookingComScore({ ...reviews, bookingcom_score: 0 }, "2026-12-29")).toBeNull();
    expect(currentBookingComScore({ ...reviews, bookingcom_score: 10.1 }, "2026-12-29")).toBeNull();
    expect(currentBookingComScore({ ...reviews, bookingcom_checked: "" }, "2026-12-29")).toBeNull();
  });
});
