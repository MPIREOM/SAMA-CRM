import { describe, expect, it } from "vitest";
import { parsePictureRecord } from "@/lib/bot/picture-record";
import { buildHistory } from "@/lib/bot/prompt";
import { chatPhotoRecord, chatPhotoUrl, isJpeg, parseChatPhotoRecord } from "../chat-photo";
import { fitSize } from "../prepare-photo";

const C = "11111111-1111-4111-8111-111111111111";
const P = "22222222-2222-4222-8222-222222222222";

describe("chat photo record", () => {
  it("reads back what it wrote, with the caption exactly as typed", () => {
    for (const caption of ["", "The chalets", "Two lines\n\nand a gap"]) {
      const body = chatPhotoRecord(C, P, caption);
      expect(parseChatPhotoRecord(body)).toEqual({ url: chatPhotoUrl(C, P), caption });
      expect(parsePictureRecord(body)).toEqual({ url: chatPhotoUrl(C, P), caption, note: "" });
    }
  });

  it("is not fooled by text that only looks like one", () => {
    for (const body of [null, "", "[photo]", "[photo] https://evil.example/a.jpg", `[photo] ${chatPhotoUrl(C, "../x")}`, `see [photo] ${chatPhotoUrl(C, P)}`]) {
      expect(parseChatPhotoRecord(body)).toBeNull();
    }
  });

  it("shows the assistant that staff sent a photo, never the address", () => {
    const turns = (caption: string) =>
      buildHistory([
        { direction: "outbound", channel: "whatsapp", status: "sent", body: chatPhotoRecord(C, P, caption) },
        { direction: "inbound", channel: "whatsapp", status: "received", body: "Thanks" },
        { direction: "outbound", channel: "whatsapp", status: "sent", body: chatPhotoRecord(C, P, caption) },
        { direction: "inbound", channel: "whatsapp", status: "received", body: "Nice" },
      ]);
    expect(turns("The pool")[1].content).toBe("[picture sent: The pool]");
    expect(turns("")[1].content).toBe("[picture sent by the hotel team]");
  });
});

it("knows a JPEG by its first bytes", () => {
  expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
  expect(isJpeg(new TextEncoder().encode("<svg onload=x>"))).toBe(false);
  expect(isJpeg(new Uint8Array())).toBe(false);
});

it("scales big photos down and leaves small ones alone", () => {
  expect(fitSize(4032, 3024)).toEqual({ width: 2048, height: 1536 });
  expect(fitSize(800, 600)).toEqual({ width: 800, height: 600 });
  expect(fitSize(10000, 1)).toEqual({ width: 2048, height: 1 });
});
