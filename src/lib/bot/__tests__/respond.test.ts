import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { createFakeAdmin, type FakeAdmin } from "@/lib/messaging/__tests__/fake-admin";
import { SAMPLE_SETTINGS } from "@/lib/messaging/templates/sample-settings";

vi.mock("server-only", () => ({}));

const roomTypes: unknown[] = [];
const settings = { ...SAMPLE_SETTINGS, bot: { ...SAMPLE_SETTINGS.bot } };
vi.mock("@/lib/bk/settings", () => ({ getSettings: vi.fn(async () => settings) }));
vi.mock("@/lib/bk/catalogue", () => ({
  getRoomTypes: vi.fn(async () => roomTypes),
  getAddons: vi.fn(async () => []),
  searchAvailability: vi.fn(async () => ({ rows: [], error: null })),
  getQuote: vi.fn(async () => ({ quote: null, error: "sold_out" })),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => admin }));

const sendWhatsAppText = vi.fn();
const sendWhatsAppImage = vi.fn();
vi.mock("@/lib/whatsapp", () => ({
  sendWhatsAppText: (...a: unknown[]) => sendWhatsAppText(...a),
  sendWhatsAppImage: (...a: unknown[]) => sendWhatsAppImage(...a),
}));
const sendEmail = vi.fn();
vi.mock("@/lib/email", () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));

import { getQuote, searchAvailability } from "@/lib/bk/catalogue";
import { respondToInbound } from "../respond";
import { HANDOFF_FALLBACK_TEXT, type CreateMessage } from "../reply";

let admin: FakeAdmin;
const CONTACT = "c1";
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

function seed(messages: Record<string, unknown>[], contact: Record<string, unknown> = {}) {
  admin = createFakeAdmin({
    bk_scheduled_messages: [],
    bk_message_log: [],
    contacts: [{ id: CONTACT, name: "Aisha", phone: "+96899123456", bot_paused_until: null, bot_handoff_reason: null, ...contact }],
    messages: messages.map((m, i) => ({ id: `m${i}`, contact_id: CONTACT, channel: "whatsapp", status: "sent", sent_by: null, provider_msg_id: null, ...m })),
  });
}

function reply(content: unknown[], stop_reason = "end_turn") {
  return { model: "claude-opus-5-5", content, stop_reason, usage: { input_tokens: 10, output_tokens: 5 } } as unknown as Anthropic.Beta.Messages.BetaMessage;
}
const says = (t: string): CreateMessage => vi.fn(async () => reply([{ type: "text", text: t }]));

const run = (create: CreateMessage, providerMsgId: string | null = "wamid.new") => respondToInbound({ contactId: CONTACT, providerMsgId }, { admin: admin as never, create, debounceMs: 0 });
const outbound = () => admin.tables.messages.filter((m) => m.direction === "outbound" && m.sent_by === "bot");

beforeEach(() => {
  Object.assign(settings.bot, { enabled: true, only_phones: "", extra_knowledge: "", pause_hours: 12, max_replies_per_day: 30 });
  sendWhatsAppText.mockReset().mockResolvedValue({ ok: true, messageId: "wamid.out", error: null });
  sendWhatsAppImage.mockReset().mockResolvedValue({ ok: true, messageId: "wamid.pic", error: null });
  roomTypes.length = 0;
  sendEmail.mockReset().mockResolvedValue({ ok: true, messageId: "e1", error: null });
  seed([{ direction: "inbound", body: "What time is check-in?", provider_msg_id: "wamid.new", sent_at: minutesAgo(0) }]);
});

describe("respondToInbound", () => {
  it("answers the guest and logs the reply as the assistant's", async () => {
    const create = says("Check-in is from 2:00 PM.");
    expect(await run(create)).toBe("replied");
    expect(sendWhatsAppText).toHaveBeenCalledWith("+96899123456", "Check-in is from 2:00 PM.");
    expect(outbound()).toEqual([expect.objectContaining({ body: "Check-in is from 2:00 PM.", status: "sent", provider_msg_id: "wamid.out", sent_by: "bot" })]);
    expect(admin.tables.contacts[0].bot_paused_until).toBeNull();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("takes the guest off offers when the assistant understood a request to stop", async () => {
    seed([{ direction: "inbound", body: "These promos every week are too much for me", provider_msg_id: "wamid.new", sent_at: minutesAgo(0) }], { consent: true, consent_source: "import" });
    const create = vi
      .fn()
      .mockResolvedValueOnce(reply([{ type: "tool_use", id: "t1", name: "stop_offers", input: {} }], "tool_use"))
      .mockResolvedValueOnce(reply([{ type: "text", text: "Understood, we won't send you offers." }]));
    expect(await run(create as unknown as CreateMessage)).toBe("replied");
    expect(admin.tables.contacts[0]).toMatchObject({ consent: false, consent_source: "whatsapp_stop" });
    expect(sendWhatsAppText).toHaveBeenCalledWith("+96899123456", "Understood, we won't send you offers.");
  });

  it("does nothing while switched off", async () => {
    settings.bot.enabled = false;
    const create = says("x");
    expect(await run(create)).toBe("skipped");
    expect(create).not.toHaveBeenCalled();
    expect(sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("answers only the listed numbers while being tried out", async () => {
    settings.bot.only_phones = "+96890000000";
    const create = says("x");
    expect(await run(create)).toBe("skipped");
    expect(create).not.toHaveBeenCalled();
    settings.bot.only_phones = "+96890000000, +968 9912 3456";
    expect(await run(create)).toBe("replied");
  });

  it("stays quiet on a conversation staff are handling", async () => {
    seed([{ direction: "inbound", body: "Hello?", provider_msg_id: "wamid.new", sent_at: minutesAgo(0) }], { bot_paused_until: new Date(Date.now() + 3600_000).toISOString() });
    const create = says("x");
    expect(await run(create)).toBe("skipped");
    expect(create).not.toHaveBeenCalled();
  });

  it("answers again once the pause has run out", async () => {
    seed([{ direction: "inbound", body: "Hello?", provider_msg_id: "wamid.new", sent_at: minutesAgo(0) }], { bot_paused_until: minutesAgo(5) });
    expect(await run(says("Hello!"))).toBe("replied");
  });

  it("leaves the answer to the run for the guest's newest message", async () => {
    seed([
      { direction: "inbound", body: "Hi", provider_msg_id: "wamid.old", sent_at: minutesAgo(1) },
      { direction: "inbound", body: "Any rooms tomorrow?", provider_msg_id: "wamid.new", sent_at: minutesAgo(0) },
    ]);
    const create = says("Let me check.");
    expect(await run(create, "wamid.old")).toBe("skipped");
    expect(create).not.toHaveBeenCalled();
    expect(await run(create, "wamid.new")).toBe("replied");
    // …and that run sees both messages.
    const params = (create as ReturnType<typeof vi.fn>).mock.calls[0][0] as { messages: unknown[] };
    expect(params.messages).toEqual([{ role: "user", content: "Hi\nAny rooms tomorrow?" }]);
  });

  it("adds nothing when someone at the hotel has already replied", async () => {
    seed([
      { direction: "inbound", body: "Hi", provider_msg_id: "wamid.new", sent_at: minutesAgo(1) },
      { direction: "outbound", body: "Hello, this is Salim at reception.", sent_at: minutesAgo(0) },
    ]);
    const create = says("x");
    expect(await run(create)).toBe("skipped");
    expect(create).not.toHaveBeenCalled();
  });

  it("does not send if staff take over while the reply is being written", async () => {
    const create: CreateMessage = vi.fn(async () => {
      admin.tables.contacts[0].bot_paused_until = new Date(Date.now() + 3600_000).toISOString();
      return reply([{ type: "text", text: "Too late" }]);
    });
    expect(await run(create)).toBe("skipped");
    expect(sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("hands over: pauses the conversation, emails the desk and tells the guest", async () => {
    const create: CreateMessage = vi
      .fn()
      .mockResolvedValueOnce(reply([{ type: "tool_use", id: "t1", name: "hand_off_to_staff", input: { reason: "existing_booking", summary: "Wants to cancel SAMA-26-ABC123." } }], "tool_use"))
      .mockResolvedValueOnce(reply([{ type: "text", text: "Our team will reply here shortly." }]));
    expect(await run(create)).toBe("handed_off");

    const contact = admin.tables.contacts[0];
    expect(contact.bot_handoff_reason).toBe("Wants to cancel SAMA-26-ABC123.");
    const hours = (new Date(String(contact.bot_paused_until)).getTime() - Date.now()) / 3600_000;
    expect(hours).toBeGreaterThan(11.9);
    expect(hours).toBeLessThanOrEqual(12);

    expect(sendWhatsAppText).toHaveBeenCalledWith("+96899123456", "Our team will reply here shortly.");
    // Default desk addresses: reservations@ and operations@.
    expect(sendEmail).toHaveBeenCalledTimes(2);
    const [to, subject, html] = sendEmail.mock.calls[0] as [string, string, string];
    expect(to).toBe("reservations@samahotel.net");
    expect(subject).toContain("Aisha");
    expect(html).toContain("Wants to cancel SAMA-26-ABC123.");
    expect(html).toContain(`/inbox?contact=${CONTACT}`);
  });

  it("alerts the desk about a group and goes on answering that guest", async () => {
    roomTypes.push({ slug: "deluxe", name_en: "Deluxe <Room>", name_ar: "ديلوكس", max_adults: 2, max_children: 1, bed_options: [], bed_config_en: "1 king bed", view_en: "City", size_sqm: null, description_en: "", amenities: [], images: [] });
    vi.mocked(searchAvailability).mockResolvedValue({ rows: [{ room_type_id: "r1", slug: "deluxe", available_count: 9, nightly: [], room_subtotal: 40, min_stay: 1, min_stay_ok: true, fits_capacity: true }], error: null });
    const taxes = { ...SAMPLE_SETTINGS.taxes, municipality_fee_enabled: true };
    vi.mocked(getQuote).mockResolvedValue({ quote: { nights: 1, nightly: [{ date: "2027-01-10", rate: 40 }], total: 49, taxes, addons: [], web_available_count: 9 } as never, error: null });
    const input = { check_in: "2027-01-10", check_out: "2027-01-11", adults: 12, children: 0, rooms: [{ room: "deluxe", count: 6 }], meals: [], guest_name: "Maryam", notes: "" };
    const create: CreateMessage = vi
      .fn()
      .mockResolvedValueOnce(reply([{ type: "tool_use", id: "t1", name: "request_group_booking", input }], "tool_use"))
      .mockResolvedValueOnce(reply([{ type: "text", text: "The team will confirm here." }]));
    expect(await run(create)).toBe("replied");
    expect(admin.tables.contacts[0].bot_paused_until).toBeNull();
    expect(sendEmail).toHaveBeenCalledTimes(2);
    const [, subject, html] = sendEmail.mock.calls[0] as [string, string, string];
    expect(subject).toBe("WhatsApp: group of 6 rooms to confirm, 2027-01-10 to 2027-01-11");
    expect(html).toContain("6 × Deluxe &lt;Room&gt; at OMR 44 each for the stay");
    expect(html).toContain("OMR 264, taxes and fees included (10% group discount");
    expect(html).toContain(`/inbox?contact=${CONTACT}`);
  });

  it("hands over with a standard message when the model cannot answer", async () => {
    expect(await run(vi.fn(async () => reply([], "refusal")))).toBe("handed_off");
    expect(sendWhatsAppText).toHaveBeenCalledWith("+96899123456", HANDOFF_FALLBACK_TEXT);
    expect(admin.tables.contacts[0].bot_paused_until).not.toBeNull();
    expect(sendEmail).toHaveBeenCalled();
  });

  it("hands over at the daily limit without calling the model", async () => {
    settings.bot.max_replies_per_day = 2;
    seed([
      { direction: "outbound", body: "a", sent_by: "bot", sent_at: minutesAgo(30) },
      { direction: "outbound", body: "b", sent_by: "bot", sent_at: minutesAgo(20) },
      { direction: "inbound", body: "and another thing", provider_msg_id: "wamid.new", sent_at: minutesAgo(0) },
    ]);
    const create = says("x");
    expect(await run(create)).toBe("handed_off");
    expect(create).not.toHaveBeenCalled();
    expect(sendWhatsAppText).toHaveBeenCalledWith("+96899123456", HANDOFF_FALLBACK_TEXT);
  });

  it("escapes guest text in the desk email", async () => {
    seed([{ direction: "inbound", body: "<script>alert(1)</script>", provider_msg_id: "wamid.new", sent_at: minutesAgo(0) }], { name: "<b>Eve</b>" });
    await run(vi.fn(async () => reply([], "refusal")));
    const html = sendEmail.mock.calls[0][2] as string;
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;b&gt;Eve&lt;/b&gt;");
  });

  it("stays silent, and never throws, when the AI service fails", async () => {
    const create: CreateMessage = vi.fn(async () => {
      throw new Error("overloaded");
    });
    expect(await run(create)).toBe("failed");
    expect(sendWhatsAppText).not.toHaveBeenCalled();
    expect(admin.tables.contacts[0].bot_paused_until).toBeNull();
  });

  it("records a failed WhatsApp send in the inbox", async () => {
    sendWhatsAppText.mockResolvedValue({ ok: false, messageId: null, error: "(#131047) outside window" });
    expect(await run(says("Hello"))).toBe("failed");
    expect(outbound()).toEqual([expect.objectContaining({ status: "failed", body: expect.stringContaining("[error: (#131047) outside window]") })]);
  });
});

describe("pictures", () => {
  const CHALET = { slug: "chalet", name_en: "Chalet", name_ar: "شاليه", bed_config_en: "1 king bed", images: ["/images/rooms/chalet/1.jpg", "/images/rooms/chalet/2.jpg", "/images/rooms/chalet/5.jpg"], bed_options: [], amenities: [] };
  const link = (n: number) => `https://www.samahotel.net/images/rooms/chalet/${n}.jpg`;
  const sends = (input: unknown, text = "Here is the chalet:", extra: unknown[] = []): CreateMessage =>
    vi
      .fn()
      .mockResolvedValueOnce(reply([{ type: "tool_use", id: "t1", name: "send_pictures", input }, ...extra], "tool_use"))
      .mockResolvedValueOnce(reply(text ? [{ type: "text", text }] : []));
  const two = { pictures: ["chalet-1", "chalet-2"], language: "en" };

  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://www.samahotel.net");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 200, headers: { "content-type": "image/jpeg", "content-length": "284076" } })));
    roomTypes.push(CHALET);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends the text, then each picture with its caption, and records them for staff", async () => {
    expect(await run(sends(two))).toBe("replied");
    expect(sendWhatsAppText.mock.calls).toEqual([["+96899123456", "Here is the chalet:"]]);
    expect(sendWhatsAppImage.mock.calls).toEqual([
      ["+96899123456", link(1), "Chalet: king bed"],
      ["+96899123456", link(2), "Chalet: sofa and coffee table"],
    ]);
    expect(sendWhatsAppText.mock.invocationCallOrder[0]).toBeLessThan(sendWhatsAppImage.mock.invocationCallOrder[0]);
    expect(outbound().map((m) => m.body)).toEqual(["Here is the chalet:", `[picture] Chalet: king bed\n${link(1)}`, `[picture] Chalet: sofa and coffee table\n${link(2)}`]);
    expect(outbound()[1]).toMatchObject({ provider_msg_id: "wamid.pic", status: "sent" });
  });

  it("captions in Arabic for an Arabic guest", async () => {
    await run(sends({ pictures: ["chalet-3"], language: "ar" }, "تفضلوا:"));
    expect(sendWhatsAppImage).toHaveBeenCalledWith("+96899123456", link(5), "شاليه: الجلسة الخارجية");
  });

  it("keeps the reply and the other pictures when one picture fails", async () => {
    sendWhatsAppImage.mockResolvedValueOnce({ ok: false, messageId: null, error: "(#131053) Media upload error" });
    expect(await run(sends(two))).toBe("replied");
    expect(sendWhatsAppText).toHaveBeenCalledTimes(1);
    expect(outbound().map((m) => m.status)).toEqual(["sent", "failed", "sent"]);
    expect(outbound()[1].body).toContain("[error: (#131053) Media upload error]");
  });

  it("points the guest to the website when none of the pictures goes out", async () => {
    sendWhatsAppImage.mockResolvedValue({ ok: false, messageId: null, error: "down" });
    expect(await run(sends(two))).toBe("replied");
    expect(sendWhatsAppText).toHaveBeenLastCalledWith("+96899123456", expect.stringContaining("https://www.samahotel.net/en/rooms/chalet"));
  });

  it("does not count pictures as replies", async () => {
    settings.bot.max_replies_per_day = 3;
    seed([
      { direction: "outbound", body: "Here is the chalet:", sent_by: "bot", sent_at: minutesAgo(30) },
      ...[1, 2, 5].map((n) => ({ direction: "outbound", body: `[picture] Chalet\n${link(n)}`, sent_by: "bot", sent_at: minutesAgo(30) })),
      { direction: "inbound", body: "And the pool?", provider_msg_id: "wamid.new", sent_at: minutesAgo(0) },
    ]);
    expect(await run(says("It is heated in winter."))).toBe("replied");
  });

  it("answers a guest who wrote while pictures were still going out", async () => {
    sendWhatsAppImage.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 15));
      if (!admin.tables.messages.some((m) => m.provider_msg_id === "wamid.next")) {
        admin.tables.messages.push({ id: "next", contact_id: CONTACT, channel: "whatsapp", status: "received", sent_by: null, direction: "inbound", body: "How much is it?", provider_msg_id: "wamid.next", sent_at: new Date().toISOString() });
      }
      return { ok: true, messageId: "wamid.pic", error: null };
    });
    await run(sends(two));
    expect(await run(says("For which dates?"), "wamid.next")).toBe("replied");
  });

  it("stops sending pictures when staff take over", async () => {
    sendWhatsAppImage.mockImplementation(async () => {
      admin.tables.contacts[0].bot_paused_until = new Date(Date.now() + 3600_000).toISOString();
      return { ok: true, messageId: "wamid.pic", error: null };
    });
    expect(await run(sends(two))).toBe("replied");
    expect(sendWhatsAppImage).toHaveBeenCalledTimes(1);
    expect(sendWhatsAppText).toHaveBeenCalledTimes(1);
  });

  it("sends them also when the same message needs a person", async () => {
    const handoff = { type: "tool_use", id: "t2", name: "hand_off_to_staff", input: { reason: "existing_booking", summary: "Wants another date; asked for chalet pictures." } };
    expect(await run(sends(two, "Here is the chalet. The team will reply about your booking.", [handoff]))).toBe("handed_off");
    expect(sendWhatsAppImage).toHaveBeenCalledTimes(2);
  });

  it("sends pictures alone when the model writes nothing", async () => {
    expect(await run(sends(two, ""))).toBe("replied");
    expect(sendWhatsAppText).not.toHaveBeenCalled();
    expect(sendWhatsAppImage).toHaveBeenCalledTimes(2);
  });

  it("sends nothing the guest supplied", async () => {
    expect(await run(sends({ pictures: ["https://evil.example/x.jpg"], language: "en" }, "We have no such picture."))).toBe("replied");
    expect(sendWhatsAppImage).not.toHaveBeenCalled();
  });
});
