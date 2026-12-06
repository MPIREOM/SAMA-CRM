import { beforeEach, describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { createFakeAdmin, type FakeAdmin } from "@/lib/messaging/__tests__/fake-admin";
import { SAMPLE_SETTINGS } from "@/lib/messaging/templates/sample-settings";

vi.mock("server-only", () => ({}));

const settings = { ...SAMPLE_SETTINGS, bot: { ...SAMPLE_SETTINGS.bot } };
vi.mock("@/lib/bk/settings", () => ({ getSettings: vi.fn(async () => settings) }));
vi.mock("@/lib/bk/catalogue", () => ({
  getRoomTypes: vi.fn(async () => []),
  getAddons: vi.fn(async () => []),
  searchAvailability: vi.fn(async () => ({ rows: [], error: null })),
  getQuote: vi.fn(async () => ({ quote: null, error: "sold_out" })),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => admin }));

const sendWhatsAppText = vi.fn();
vi.mock("@/lib/whatsapp", () => ({ sendWhatsAppText: (...a: unknown[]) => sendWhatsAppText(...a) }));
const sendEmail = vi.fn();
vi.mock("@/lib/email", () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));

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
