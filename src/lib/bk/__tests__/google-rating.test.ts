import { describe, expect, it } from "vitest";
import { currentGoogleRating } from "../google-rating";

const reviews = { google: "", tripadvisor: "", google_rating: 4.4, google_count: 932, google_checked: "2026-12-25" };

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
