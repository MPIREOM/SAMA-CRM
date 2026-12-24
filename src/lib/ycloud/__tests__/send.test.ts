import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { sendWhatsAppImage, sendWhatsAppTemplateComponents, sendWhatsAppText } from "@/lib/whatsapp";
import { sendWhatsApp } from "@/lib/messaging/providers/whatsapp";
import { EXTERNAL_ID_PREFIX } from "../client";
import { fromYCloudComponents, toYCloudComponents, ycloudEndpointStatus, ycloudNumber } from "../admin";

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const sent = () => {
  const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
  return { url: String(url), headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) };
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("YCLOUD_API_KEY", "yc-key");
  vi.stubEnv("YCLOUD_WHATSAPP_NUMBER", "+968 7683 2224");
  // The old Cloud API variables may still be there: YCloud must win.
  vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "old-token");
  vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "12345");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("sending through YCloud", () => {
  it("sends a template directly from the hotel's number, tagged as ours", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: "y1", wamid: "wamid.1", status: "sent" }));
    const r = await sendWhatsApp("+96899123456", "sama_booking_confirmation", "ar", ["Ahmed", "x\ny"]);
    expect(r).toMatchObject({ ok: true, stubbed: false, messageId: "wamid.1" });
    const { url, headers, body } = sent();
    expect(url).toBe("https://api.ycloud.com/v2/whatsapp/messages/sendDirectly");
    expect(headers["X-API-Key"]).toBe("yc-key");
    expect(body.from).toBe("+96876832224");
    expect(body.to).toBe("+96899123456");
    expect(body.externalId.startsWith(EXTERNAL_ID_PREFIX)).toBe(true);
    expect(body.template.language.code).toBe("ar");
    expect(body.template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual(["Ahmed", "x y"]);
    expect(body.messaging_product).toBeUndefined();
  });

  it("sends free text, and numbers button indexes", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: "y2" }));
    expect(await sendWhatsAppText("+96899123456", "Hello")).toEqual({ ok: true, messageId: "y2", error: null });
    expect(sent().body).toMatchObject({ type: "text", text: { body: "Hello" } });

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(json({ id: "y3" }));
    await sendWhatsAppTemplateComponents("+96899123456", "t", "en", [{ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "a" }] }]);
    expect(sent().body.template.components[0].index).toBe(0);
  });

  it("sends a picture by link with its caption", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: "y4", wamid: "wamid.4", status: "sent" }));
    expect(await sendWhatsAppImage("+96899123456", "https://www.samahotel.net/a.jpg", "The pool")).toEqual({ ok: true, messageId: "wamid.4", error: null });
    expect(sent().body).toMatchObject({ type: "image", image: { link: "https://www.samahotel.net/a.jpg", caption: "The pool" } });
  });

  it("never falls back to the Cloud API when the number is missing", async () => {
    vi.stubEnv("YCLOUD_WHATSAPP_NUMBER", "");
    const r = await sendWhatsApp("+96899123456", "t", "en", []);
    expect(r.stubbed).toBe(true);
    expect(r.error).toContain("YCLOUD_WHATSAPP_NUMBER");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still uses the Cloud API without a YCloud key", async () => {
    vi.stubEnv("YCLOUD_API_KEY", "");
    fetchMock.mockResolvedValueOnce(json({ messages: [{ id: "wamid.meta" }] }));
    const r = await sendWhatsApp("+96899123456", "t", "en", []);
    expect(r.messageId).toBe("wamid.meta");
    expect(sent().url).toContain("graph.facebook.com");
  });
});

describe("YCloud refusals", () => {
  const refuse = async (error: Record<string, unknown>, status: number) => {
    fetchMock.mockResolvedValueOnce(json({ error: { status, ...error } }, status));
    return sendWhatsApp("+96899123456", "sama_booking_confirmation", "en", ["a"]);
  };

  it("a template that is not approved is final and names the template", async () => {
    const r = await refuse({ code: "WHATSAPP_TEMPLATE_UNAVAILABLE", message: "The template is unavailable." }, 403);
    expect(r.retryable).toBe(false);
    expect(r.reason).toContain("Template sama_booking_confirmation (en) is not approved in Meta");
  });

  it("passes Meta's own error through with its code", async () => {
    const r = await refuse({ code: "BAD_REQUEST", message: "x", whatsappApiError: { message: "Re-engagement message", code: "131047" } }, 400);
    expect(r.code).toBe(131047);
    expect(r.retryable).toBe(false);
  });

  it("retries an empty balance, throttling and outages; not a bad key", async () => {
    const balance = await refuse({ code: "BALANCE_INSUFFICIENT", message: "Not enough balance." }, 403);
    expect(balance.retryable).toBe(true);
    expect(balance.reason).toContain("balance is empty");
    expect((await refuse({ code: "TOO_MANY_REQUESTS", message: "slow down" }, 429)).retryable).toBe(true);
    expect((await refuse({ code: "SERVICE_UNAVAILABLE", message: "later" }, 503)).retryable).toBe(true);
    expect((await refuse({ code: "UNAUTHORIZED", message: "bad key" }, 401)).retryable).toBe(false);
  });

  it("does not retry after a timeout — the guest may already have the message", async () => {
    fetchMock.mockRejectedValueOnce(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }));
    const r = await sendWhatsApp("+96899123456", "t", "en", []);
    expect(r.ok).toBe(false);
    expect(r.retryable).toBe(false);
  });

  it("treats a 200 with status failed as a failure", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: "y9", status: "failed", errorCode: "131026", errorMessage: "Undeliverable" }));
    const r = await sendWhatsApp("+96899123456", "t", "en", []);
    expect(r.ok).toBe(false);
    expect(r.code).toBe(131026);
  });
});

describe("YCloud account", () => {
  it("finds the hotel's number and its account", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ items: [{ phoneNumber: "+96899999999", wabaId: "other" }, { phoneNumber: "+96876832224", wabaId: "waba-1", status: "CONNECTED" }] })
    );
    const r = await ycloudNumber();
    expect(r.ok && r.data.wabaId).toBe("waba-1");
    fetchMock.mockResolvedValueOnce(json({ items: [] }));
    const none = await ycloudNumber();
    expect(!none.ok && none.error).toContain("not connected in this YCloud account");
  });

  it("checks the webhook endpoint's address and events", async () => {
    fetchMock.mockResolvedValueOnce(json({ items: [{ url: "https://h.example/api/webhooks/ycloud/", status: "active", enabledEvents: ["whatsapp.message.updated"] }] }));
    const r = await ycloudEndpointStatus("https://h.example/api/webhooks/ycloud");
    expect(r.ok && r.data).toEqual({ found: true, status: "active", missingEvents: ["whatsapp.inbound_message.received"] });
  });

  it("swaps the media sample field both ways", () => {
    const ours = [{ type: "HEADER", format: "IMAGE", example: { header_handle: ["https://h.example/a.jpg"] } }, { type: "BODY", text: "Hi" }];
    const theirs = toYCloudComponents(ours);
    expect(theirs[0].example).toEqual({ header_url: ["https://h.example/a.jpg"] });
    expect(fromYCloudComponents(theirs)).toEqual(ours);
  });
});
