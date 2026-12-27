import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadBookingDraft, saveBookingDraft, takeOutOfDraft } from "../booking-draft";

// Beds and meals belong to a room, not to its number: they must stay with it
// when another room is added or taken out.

const store = new Map<string, string>();
vi.stubGlobal("sessionStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });

const contact = { fullName: "A Guest", email: "", countryCode: "+968", phone: "", promoCode: "", specialRequests: "" };
const save = (slugs: string[], beds: ("twin" | "king" | "")[], without: number[]) =>
  saveBookingDraft(slugs, { ...contact, beds }, { breakfast: { quantity: 1, note: "", without } });

describe("booking draft for several rooms", () => {
  beforeEach(() => store.clear());

  it("keeps each room's bed and meals when the first room is taken out", () => {
    save(["chalet", "city", "mountain"], ["", "twin", "king"], [2]);
    takeOutOfDraft(["chalet", "city", "mountain"], 0);
    const draft = loadBookingDraft(["city", "mountain"]);
    expect(draft?.beds).toEqual(["twin", "king"]);
    expect(draft?.addons.breakfast.without).toEqual([1]);
  });

  it("knows which of two alike rooms left", () => {
    save(["city", "city"], ["twin", "king"], [0]);
    takeOutOfDraft(["city", "city"], 0);
    const draft = loadBookingDraft(["city"]);
    expect(draft?.beds).toEqual(["king"]);
    expect(draft?.addons.breakfast.without).toEqual([]);
  });

  it("follows the rooms when one was taken out on the results page", () => {
    save(["chalet", "city", "mountain"], ["", "twin", "king"], [2]);
    expect(loadBookingDraft(["chalet", "mountain"])).toMatchObject({ beds: ["", "king"], addons: { breakfast: { without: [1] } } });
  });

  it("asks for the bed again rather than guess between two alike", () => {
    save(["city", "city", "chalet"], ["twin", "king", ""], []);
    expect(loadBookingDraft(["city", "chalet"])?.beds).toEqual(["", ""]);
  });

  it("keeps everything when a room is added, and leaves the new one open", () => {
    save(["city", "mountain"], ["twin", "king"], [0]);
    expect(loadBookingDraft(["city", "mountain", "city"])).toMatchObject({ beds: ["twin", "king", ""], addons: { breakfast: { without: [0] } } });
  });

  it("an extra bed stays in its room: not in one added later, and gone with the room that had it", () => {
    const withBed = (slugs: string[], without: number[]) => saveBookingDraft(slugs, { ...contact, beds: [] }, { "extra-bed": { quantity: 1, note: "", without } });
    withBed(["family"], []);
    expect(loadBookingDraft(["family", "chalet"])?.addons["extra-bed"]).toMatchObject({ quantity: 1, without: [1] });
    withBed(["family", "chalet"], [1]);
    takeOutOfDraft(["family", "chalet"], 0);
    expect(loadBookingDraft(["chalet"])?.addons["extra-bed"].quantity).toBe(0);
  });

  it("uses the newest choices, not older ones kept for the same rooms", () => {
    save(["city", "mountain"], ["twin", "twin"], []);
    save(["city", "mountain", "chalet"], ["king", "king", ""], []);
    expect(loadBookingDraft(["city", "mountain"])?.beds).toEqual(["king", "king"]);
  });

  it("gives each room looked at on its own what was typed there", () => {
    save(["city"], ["king"], []);
    save(["chalet"], [""], []);
    expect(loadBookingDraft(["city"])?.beds).toEqual(["king"]);
    expect(loadBookingDraft(["suite"])).toMatchObject({ fullName: "A Guest", beds: [], addons: {} });
  });
});
