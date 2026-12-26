import { describe, expect, it } from "vitest";
import en from "../../../../messages/en.json";
import ar from "../../../../messages/ar.json";
import { EMPTY_GROUP_REQUEST, GROUP_KINDS, GROUP_NEEDS, groupRequestErrors, groupRequestText, type GroupRequest } from "../group-request";

const sayIn = (messages: typeof en | typeof ar) => (key: string, values: Record<string, string> = {}) => {
  const found = key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], messages.groups.message);
  if (typeof found !== "string") throw new Error(`missing groups.message.${key}`);
  return found.replace(/\{(\w+)\}/g, (_, k: string) => values[k]);
};
const full: GroupRequest = { kind: "company", organisation: "Example LLC", name: "Sara", from: "2027-01-18", to: "2027-01-20", rooms: "12", people: "20", needs: ["breakfast", "hall"], notes: " Two days of training " };

describe("group request", () => {
  it("asks for a name and a size, and for dates in order", () => {
    expect(groupRequestErrors(EMPTY_GROUP_REQUEST)).toEqual(["name", "size"]);
    expect(groupRequestErrors({ ...full, rooms: "" })).toEqual([]);
    expect(groupRequestErrors({ ...full, to: "2027-01-17" })).toEqual(["dates"]);
  });

  it("writes one line per answer", () => {
    expect(groupRequestText(full, sayIn(en), (d) => d).split("\n")).toEqual([
      "Hello Sama Hotel, we would like a quotation for a group.",
      "",
      "Type: Company or government",
      "Organisation: Example LLC",
      "Name: Sara",
      "Dates: 2027-01-18 to 2027-01-20",
      "Rooms: 12",
      "People: 20",
      "We also need: breakfast, banquet hall",
      "Notes: Two days of training",
    ]);
  });

  it("leaves empty answers out and says when the dates are open", () => {
    const text = groupRequestText({ ...EMPTY_GROUP_REQUEST, name: "Sara", people: "30" }, sayIn(en), (d) => d);
    expect(text).toContain("Dates: not fixed yet");
    expect(text).not.toMatch(/Rooms|Notes|Organisation|We also need/);
  });

  it("has every kind and need in both languages", () => {
    for (const messages of [en, ar]) {
      for (const kind of GROUP_KINDS) expect(sayIn(messages)(`kinds.${kind}`)).toBeTruthy();
      for (const need of GROUP_NEEDS) expect(sayIn(messages)(`needNames.${need}`)).toBeTruthy();
    }
  });
});
