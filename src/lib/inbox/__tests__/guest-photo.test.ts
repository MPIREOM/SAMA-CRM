import { describe, expect, it } from "vitest";
import type { Message } from "@/lib/database.types";
import { buildHistory } from "@/lib/bot/prompt";
import { chatPhotoRecord, chatPhotoUrl, photoType } from "../chat-photo";
import { parsePhotoPlaceholder, photoOfMessage, photoPlaceholder } from "../guest-photo";
import { mergeMessages } from "../merge-messages";

const C = "11111111-1111-4111-8111-111111111111";
const OTHER = "33333333-3333-4333-8333-333333333333";
const P = "22222222-2222-4222-8222-222222222222";

describe("a guest's photo in the chat", () => {
  it("keeps the caption while the file is on its way", () => {
    expect(photoPlaceholder(undefined)).toBe("[image]");
    expect(photoPlaceholder("  ")).toBe("[image]");
    expect(parsePhotoPlaceholder(photoPlaceholder("Our booking\nfor today"))).toBe("Our booking\nfor today");
    expect(photoOfMessage({ contact_id: C, body: "[image]\nOur booking" })).toEqual({ url: null, caption: "Our booking" });
  });

  it("shows the photo once it is saved, in its own guest's chat only", () => {
    const body = chatPhotoRecord(C, P, "Our booking");
    expect(photoOfMessage({ contact_id: C, body })).toEqual({ url: chatPhotoUrl(C, P), caption: "Our booking" });
    expect(photoOfMessage({ contact_id: OTHER, body })).toBeNull();
  });

  it("leaves other messages alone", () => {
    for (const body of [null, "", "Hello", "[image] of the pool", "[imagen]", "[audio]"]) {
      expect(photoOfMessage({ contact_id: C, body })).toBeNull();
    }
  });

  it("reads the same to the assistant before and after the file is saved, without an address", () => {
    const read = (body: string) => buildHistory([{ direction: "inbound", channel: "whatsapp", status: "received", body }]);
    expect(read(chatPhotoRecord(C, P, ""))).toEqual([{ role: "user", content: "[image]" }]);
    expect(read(chatPhotoRecord(C, P, "Is this the road?"))).toEqual([{ role: "user", content: "[image]\nIs this the road?" }]);
    expect(read("[image]\nIs this the road?")).toEqual([{ role: "user", content: "[image]\nIs this the road?" }]);
  });
});

it("tells a JPEG and a PNG by their first bytes, and nothing else", () => {
  expect(photoType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
  expect(photoType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
  expect(photoType(new TextEncoder().encode("<svg onload=x>"))).toBeNull();
});

describe("catching up", () => {
  const m = (id: string, status = "received", body = id) => ({ id, status, body }) as Message;

  it("adds what was missed, refreshes what changed and drops nothing", () => {
    const shown = [m("old"), m("a", "sent"), m("photo", "received", "[image]"), m("temp-1", "sending")];
    const merged = mergeMessages(shown, [m("late"), m("a", "read"), m("photo", "received", "[photo] x")]);
    expect(merged.map((x) => [x.id, x.status, x.body])).toEqual([
      ["old", "received", "old"],
      ["a", "read", "a"],
      ["photo", "received", "[photo] x"],
      ["temp-1", "sending", "temp-1"],
      ["late", "received", "late"],
    ]);
  });

  it("hands back the same list when nothing changed, so the page does not redraw", () => {
    const shown = [m("a"), m("b")];
    expect(mergeMessages(shown, [m("b")])).toBe(shown);
  });
});
