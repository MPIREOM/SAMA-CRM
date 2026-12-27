import { describe, expect, it } from "vitest";
import { guestLanguage, hasLeft, sameGuestName, sharedNumbers, websiteMatch } from "../plan";

const use = (phone: string, name: string, checkIn = "2026-12-26") => ({ phone, name, checkIn });

describe("sharedNumbers", () => {
  it("keeps the number of a guest and of a family arriving together", () => {
    expect(sharedNumbers([use("+1", "Salim Test"), use("+1", "MR SALIM TEST"), use("+1", "Salim Test", "2026-11-01"), use("+2", "Anna Muster"), use("+2", "Paul Muster"), use("+2", "Eva Muster")]).size).toBe(0);
  });

  it("knows a tour company's number by its many guests, or by other guests on other days", () => {
    const shared = sharedNumbers([use("+1", "A One"), use("+1", "B Two"), use("+1", "C Three"), use("+1", "D Four"), use("+2", "Anna Muster"), use("+2", "Salim Test", "2026-12-20")]);
    expect(Array.from(shared)).toEqual(["+1", "+2"]);
  });
});

describe("websiteMatch", () => {
  const bookings = [
    { name: "Salim Said Al Test", phone: "+96891234567", checkIn: "2026-12-24", checkOut: "2026-12-26" },
    { name: "Anna Muster", phone: "+491700000001", checkIn: "2026-12-25", checkOut: "2026-12-26" },
  ];
  const stay = { checkIn: "2026-12-25", checkOut: "2026-12-26" };
  it("goes by the number first, then by the name", () => {
    expect(websiteMatch({ ...stay, name: "Somebody Else", phone: "+491700000001" }, bookings)).toBe(bookings[1]);
    expect(websiteMatch({ ...stay, name: "SALIM AL TEST", phone: null }, bookings)).toBe(bookings[0]);
    expect(websiteMatch({ ...stay, name: "Salim Example", phone: "+96890000000" }, bookings)).toBeNull();
  });
  it("leaves another stay of the same guest alone", () => {
    expect(websiteMatch({ name: "Anna Muster", phone: "+491700000001", checkIn: "2026-12-19", checkOut: "2026-12-20" }, bookings)).toBeNull();
  });
  it("needs more than one word in common", () => {
    expect(sameGuestName("Anna", "Anna Muster")).toBe(false);
    expect(sameGuestName("Al Test", "Salim Al Test")).toBe(false);
    expect(sameGuestName("Muster Anna", "ANNA MARIA MUSTER")).toBe(true);
  });
});

describe("hasLeft", () => {
  it("takes guests who checked out today or in the seven days before", () => {
    const days = ["2026-12-27", "2026-12-26", "2026-12-19", "2026-12-18"];
    expect(days.map((d) => hasLeft(d, "2026-12-26"))).toEqual([false, true, true, false]);
  });
});

describe("guestLanguage", () => {
  it("follows the nationality, then the number", () => {
    expect(guestLanguage({ name: "Salim Test", nationality: "OM", phone: null })).toBe("ar");
    expect(guestLanguage({ name: "Ravi Test", nationality: "IN", phone: "+96891234567" })).toBe("en");
    expect(guestLanguage({ name: "Salim Test", nationality: null, phone: "+96891234567" })).toBe("ar");
    expect(guestLanguage({ name: "Anna Muster", nationality: null, phone: "+491700000001" })).toBe("en");
    expect(guestLanguage({ name: "سالم الاختبار", nationality: null, phone: null })).toBe("ar");
  });
});
