import { describe, expect, it } from "vitest";
import { ANSWER_DAYS, cookieValue, isLiveHost, mayAsk, mayReport, purchaseOf, purchaseUrl, readAnswer, saveAnswer, toUsd } from "../pixel";

const NOW = Date.parse("2027-01-05T09:00:00Z");
const DAY = 86_400_000;
const room = (over = {}) => ({ source: "website", status: "confirmed", created_at: "2027-01-05T08:59:00Z", total_omr: 160, ...over });

describe("where Meta is told anything", () => {
  it("only on the real website", () => {
    expect(isLiveHost("www.samahotel.net")).toBe(true);
    expect(isLiveHost("sama-crm-git-x.vercel.app")).toBe(false);
    expect(isLiveHost("localhost")).toBe(false);
  });
  it("never from a booking's own pages or the staff site", () => {
    expect(mayReport("/ar")).toBe(true);
    expect(mayReport("/en/book/chalet")).toBe(true);
    for (const path of ["/en/booking/SAMA-1", "/ar/booking/SAMA-1/manage", "/dashboard", "/reservations", "/checkin", "/english"]) expect(mayReport(path)).toBe(false);
  });
  it("asks on guest pages, not on the form or the privacy page", () => {
    for (const path of ["/en", "/ar/book", "/en/rooms/chalet"]) expect(mayAsk(path)).toBe(true);
    for (const path of ["/en/book/chalet", "/ar/book/rooms", "/en/booking/SAMA-1", "/ar/privacy", "/login"]) expect(mayAsk(path)).toBe(false);
  });
});

describe("the guest's answer", () => {
  it("no answer, an old one or a broken one counts for nothing", () => {
    expect(readAnswer(null, NOW)).toBeNull();
    expect(readAnswer("{", NOW)).toBeNull();
    expect(readAnswer(JSON.stringify({ v: 0, answer: "yes", at: NOW }), NOW)).toBeNull();
    expect(readAnswer(JSON.stringify({ v: 1, answer: "maybe", at: NOW }), NOW)).toBeNull();
    expect(readAnswer(saveAnswer("yes", NOW), NOW + (ANSWER_DAYS + 1) * DAY)).toBeNull();
  });
  it("is kept", () => {
    expect(readAnswer(saveAnswer("yes", NOW), NOW + DAY)).toBe("yes");
    expect(readAnswer(saveAnswer("no", NOW), NOW + DAY)).toBe("no");
  });
});

describe("a booking", () => {
  it("counts with its whole price in dollars", () => {
    expect(toUsd(90)).toBe(234.07);
    expect(purchaseOf([room()], "abc", NOW)).toEqual({ id: "abc", value: 416.13, currency: "USD", rooms: 1 });
    expect(purchaseOf([room(), room({ total_omr: 40 })], "abc", NOW)).toMatchObject({ value: 520.16, rooms: 2 });
  });
  it("does not count when reopened later, made by the desk, or cancelled", () => {
    expect(purchaseOf([room({ created_at: "2027-01-05T08:00:00Z" })], "abc", NOW)).toBeNull();
    expect(purchaseOf([room({ source: "staff" })], "abc", NOW)).toBeNull();
    expect(purchaseOf([room({ status: "cancelled" })], "abc", NOW)).toBeNull();
    expect(purchaseOf([room(), room({ status: "cancelled" })], "abc", NOW)).toBeNull();
    expect(purchaseOf([room({ total_omr: 0 })], "abc", NOW)).toBeNull();
    expect(purchaseOf([], "abc", NOW)).toBeNull();
  });
  it("is sent without the address of the booking's page", () => {
    const p = purchaseOf([room()], "abc", NOW)!;
    const url = new URL(purchaseUrl(p, { locale: "ar", origin: "https://www.samahotel.net", now: NOW, fbp: "fb.1.1.2" }));
    expect(url.origin + url.pathname).toBe("https://www.facebook.com/tr");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      id: "1953291762684922",
      ev: "Purchase",
      dl: "https://www.samahotel.net/ar/booking",
      ts: String(NOW),
      eid: "abc",
      "cd[value]": "416.13",
      "cd[currency]": "USD",
      "cd[num_items]": "1",
      fbp: "fb.1.1.2",
    });
  });
});

describe("cookieValue", () => {
  it("finds one cookie", () => {
    expect(cookieValue("a=1; _fbp=fb.1.2.3; _fbc=x", "_fbp")).toBe("fb.1.2.3");
    expect(cookieValue("a=1", "_fbp")).toBeUndefined();
  });
});
