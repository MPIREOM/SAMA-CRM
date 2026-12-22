import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { inboundToValue, outboundToStatuses, verifyYCloudSignature } from "../webhook";

const SECRET = "whsec_test";
const NOW = 1_797_900_000_000;
const T = String(NOW / 1000);
const BODY = '{"id":"evt_1","text":"مرحبا"}';
const sign = (t: string, body: string, secret = SECRET) => createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");

describe("verifyYCloudSignature", () => {
  it("accepts a fresh signature over the raw body, in either letter case", () => {
    expect(verifyYCloudSignature(`t=${T},s=${sign(T, BODY)}`, BODY, SECRET, NOW)).toBe(true);
    expect(verifyYCloudSignature(`t=${T}, s=${sign(T, BODY).toUpperCase()}`, BODY, SECRET, NOW)).toBe(true);
  });
  it("accepts any matching signature while a secret is being rotated", () => {
    expect(verifyYCloudSignature(`t=${T},s=${sign(T, BODY, "old")},s=${sign(T, BODY)}`, BODY, SECRET, NOW)).toBe(true);
  });
  it("refuses a changed body, a wrong secret, an old timestamp and malformed headers", () => {
    const good = `t=${T},s=${sign(T, BODY)}`;
    expect(verifyYCloudSignature(good, BODY + " ", SECRET, NOW)).toBe(false);
    expect(verifyYCloudSignature(good, BODY, "other", NOW)).toBe(false);
    expect(verifyYCloudSignature(good, BODY, SECRET, NOW + 301_000)).toBe(false);
    for (const h of [null, "", "t=1", `s=${sign(T, BODY)}`, `t=${T},s=zz`, `t=${T},t=${T},s=${sign(T, BODY)}`]) {
      expect(verifyYCloudSignature(h, BODY, SECRET, NOW)).toBe(false);
    }
  });
});

describe("event conversion", () => {
  it("turns a guest's message into the Cloud API shape", () => {
    const v = inboundToValue({
      id: "63f8",
      wamid: "wamid.in",
      from: "+96899123456",
      to: "+96876832224",
      type: "text",
      text: { body: "Hello" },
      sendTime: "2026-12-22T10:00:00.000Z",
      customerProfile: { name: "Salim" },
    });
    expect(v.contacts).toEqual([{ profile: { name: "Salim" } }]);
    expect(v.messages![0]).toMatchObject({ id: "wamid.in", from: "+96899123456", type: "text", text: { body: "Hello" }, timestamp: "1797933600" });
  });

  it("reports a status under both ids and keeps Meta's reason on a failure", () => {
    expect(outboundToStatuses({ id: "y1", wamid: "wamid.1", status: "read" })).toEqual([
      { id: "wamid.1", status: "read" },
      { id: "y1", status: "read" },
    ]);
    const [s] = outboundToStatuses({
      id: "y1",
      status: "failed",
      errorCode: "131026",
      whatsappApiError: { code: "131026", message: "(#131026) Message undeliverable", error_data: { details: "No WhatsApp account" } },
    });
    expect(s.errors).toEqual([{ code: 131026, message: "Message undeliverable", error_data: { details: "No WhatsApp account" } }]);
  });
});
