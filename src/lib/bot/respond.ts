import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSettings } from "@/lib/bk/settings";
import { getAddons, getQuote, getRoomTypes, searchAvailability } from "@/lib/bk/catalogue";
import type { AllSettings } from "@/lib/bk/types";
import { muscatToday } from "@/lib/booking-engine/dates";
import { appOrigin } from "@/lib/app-url";
import { sendWhatsAppImage, sendWhatsAppText } from "@/lib/whatsapp";
import { sendEmail } from "@/lib/email";
import { parseRecipients } from "@/lib/messaging/recipients";
import { stopOffers } from "@/lib/marketing-consent";
import { logger } from "@/lib/logger";
import { buildHistory, buildSystemPrompt, phoneAllowed, type ChatTurn } from "./prompt";
import { parsePictureRecord, pictureRecord } from "./picture-record";
import { buildPictures, pictureReachable, picturesFallbackText } from "./pictures";
import { generateReply, HANDOFF_FALLBACK_TEXT, type CreateMessage, type ReplyDeps, type ReplyResult } from "./reply";
import { GROUP_DISCOUNT_MIN_ROOMS } from "@/lib/booking-engine/group-plan";
import { currentOffers } from "@/lib/booking-engine/offers";
import { maxRoomsOf } from "@/lib/booking-engine/groups";
import type { GroupRequest, Handoff } from "./tool-shared";

// The WhatsApp assistant's side effects: decide whether to answer an inbound
// message, generate the reply, send it, and hand over to staff when needed.
// Every failure ends in silence + a log line — the message is still in the
// inbox for staff, exactly as before the assistant existed.

type Admin = ReturnType<typeof createAdminClient>;

// Guests often send a thought as several quick messages. Each one starts a
// run; every run waits this long and only the run for the newest message
// answers, with all of them in view.
const DEBOUNCE_MS = 2500;
const HISTORY_DAYS = 3;
// Enough rows to count a day of replies up to the limit: each can bring three
// pictures, stored as messages of their own. The model gets the last 24 turns.
const HISTORY_ROWS = 200;

export function assistantConfigured(): boolean {
  const key = process.env.ANTHROPIC_API_KEY;
  return Boolean(key && !key.includes("YOUR_"));
}

/** True when migration 0016 (the assistant's columns) is on this database. */
export async function assistantDatabaseReady(): Promise<boolean> {
  const admin = createAdminClient();
  const [contacts, messages] = await Promise.all([
    admin.from("contacts").select("bot_paused_until").limit(1),
    admin.from("messages").select("sent_by").limit(1),
  ]);
  return !contacts.error && !messages.error;
}

function createMessage(): CreateMessage {
  const client = new Anthropic({ timeout: 45_000, maxRetries: 1 });
  return (params) => client.beta.messages.create(params);
}

async function loadKnowledge(settings: AllSettings, effects: Pick<ReplyDeps, "onStopOffers" | "onGroupRequest">): Promise<{ system: string; deps: ReplyDeps }> {
  const [roomTypes, addons] = await Promise.all([getRoomTypes(), getAddons()]);
  const siteOrigin = appOrigin();
  const pictures = buildPictures(roomTypes, settings.site, siteOrigin);
  return {
    system: buildSystemPrompt({ settings, roomTypes, addons, pictures, siteOrigin, maxOnlineRooms: Math.min(maxRoomsOf(settings.booking), GROUP_DISCOUNT_MIN_ROOMS - 1), offers: { ...settings.offers, list: currentOffers(settings.offers.list, muscatToday()) } }),
    deps: {
      searchAvailability,
      getQuote,
      roomNames: new Map(roomTypes.map((r) => [r.slug, { en: r.name_en, ar: r.name_ar, maxAdults: r.max_adults, maxChildren: r.max_children }])),
      maxRooms: maxRoomsOf(settings.booking),
      siteOrigin,
      ...effects,
      pictures,
      pictureReachable,
    },
  };
}

/** Generate a reply without sending anything — the "Try the assistant" box in the back-office. */
export async function previewReply(history: ChatTurn[]): Promise<ReplyResult> {
  const settings = await getSettings();
  const { system, deps } = await loadKnowledge(settings, { onStopOffers: async () => {}, onGroupRequest: async () => true }); // a preview changes nothing
  return generateReply({ system, today: muscatToday(), history, deps, create: createMessage() });
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

type Guest = { id: string; name: string; phone: string };

/** Email the desk's addresses; true when at least one of them took it. */
async function alertDesk(settings: AllSettings, contact: Guest, subject: string, body: string): Promise<boolean> {
  const recipients = parseRecipients(settings.messaging.notify_email, 5);
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#2e1215">
${body}
<p><a href="${appOrigin()}/inbox?contact=${contact.id}">Open the conversation</a></p></div>`;
  const results = await Promise.all(recipients.map((to) => sendEmail(to, subject, html)));
  const failed = results.filter((r) => !r.ok);
  if (failed.length > 0 || recipients.length === 0) {
    logger.warn("bot", "desk alert not sent to every address", { addresses: recipients.length, failed: failed.length, error: failed[0]?.error ?? null });
  }
  return failed.length < recipients.length;
}

async function notifyStaff(settings: AllSettings, contact: Guest, handoff: Handoff, lastMessage: string): Promise<void> {
  await alertDesk(
    settings,
    contact,
    `WhatsApp: ${contact.name} needs a reply`,
    `<p><strong>A WhatsApp guest needs a person.</strong> The assistant has stopped answering this conversation.</p>
<p><strong>Guest:</strong> ${esc(contact.name)} (${esc(contact.phone)})<br/>
<strong>Why:</strong> ${esc(handoff.reason.replace(/_/g, " "))}<br/>
<strong>Summary:</strong> ${esc(handoff.summary || "—")}<br/>
<strong>Last message:</strong> ${esc(lastMessage.slice(0, 500))}</p>`
  );
}

/** A group wants to book: everything the desk needs to book it at the price the guest was given. */
async function notifyGroupRequest(settings: AllSettings, contact: Guest, r: GroupRequest): Promise<boolean> {
  const discount = r.discountPct > 0 ? ` (${r.discountPct}% group discount on the rooms already taken off; without it OMR ${r.normalTotal})` : "";
  const lines: [string, string][] = [
    ["Name for the booking", r.guestName],
    ["WhatsApp", `${contact.phone} (${contact.name})`],
    ["Stay", `${r.checkIn} to ${r.checkOut}, ${r.nights} ${r.nights === 1 ? "night" : "nights"}`],
    ["Guests", `${r.adults} adults, ${r.children} children`],
    ["Rooms", r.rooms.map((room) => `${room.count} × ${room.name} at OMR ${room.price} each for the stay`).join("; ")],
    ["Meals", r.meals.length > 0 ? `${r.meals.join(", ")}, every night, in the price` : "none"],
    ["Total given to the guest", `OMR ${r.total}, taxes and fees included${discount}`],
    ["Other wishes", r.notes || "none"],
  ];
  try {
    return await alertDesk(
      settings,
      contact,
      `WhatsApp: group of ${r.roomCount} rooms to confirm, ${r.checkIn} to ${r.checkOut}`,
      `<p><strong>A group wants to book ${r.roomCount} rooms.</strong> The rooms are not held yet. Please take them off the website, then confirm to the guest in the conversation.</p>
<p>${lines.map(([k, v]) => `<strong>${k}:</strong> ${esc(v)}`).join("<br/>\n")}</p>`
    );
  } catch (e) {
    logger.warn("bot", "group alert failed", { error: (e as Error).message });
    return false;
  }
}

export interface InboundRef {
  contactId: string;
  /** Meta's id of the inbound message that triggered this run. */
  providerMsgId: string | null;
}

/**
 * Answer one inbound WhatsApp message, if the assistant should. Never throws.
 * The database client, the model call and the wait are injectable for tests.
 */
export async function respondToInbound(
  ref: InboundRef,
  opts: { admin?: Admin; create?: CreateMessage; debounceMs?: number } = {}
): Promise<"replied" | "handed_off" | "skipped" | "failed"> {
  try {
    const settings = await getSettings();
    const bot = settings.bot;
    if (!bot.enabled) return "skipped";
    if (!opts.create && !assistantConfigured()) {
      logger.warn("bot", "assistant is switched on but ANTHROPIC_API_KEY is not set");
      return "skipped";
    }

    const admin = opts.admin ?? createAdminClient();
    const loadContact = async () => {
      const { data, error } = await admin.from("contacts").select("*").eq("id", ref.contactId).maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    };
    const isPaused = (until: string | null | undefined) => Boolean(until && new Date(until).getTime() > Date.now());

    let contact = await loadContact();
    if (!contact || !contact.phone) return "skipped";
    if (!phoneAllowed(contact.phone, bot.only_phones)) return "skipped";
    if (isPaused(contact.bot_paused_until)) return "skipped";

    const wait = opts.debounceMs ?? DEBOUNCE_MS;
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));

    const since = new Date(Date.now() - HISTORY_DAYS * 86400_000).toISOString();
    const { data: recent, error: histErr } = await admin
      .from("messages")
      .select("direction, body, status, channel, provider_msg_id, sent_at, sent_by")
      .eq("contact_id", ref.contactId)
      .gte("sent_at", since)
      .order("sent_at", { ascending: false })
      .limit(HISTORY_ROWS);
    if (histErr) throw new Error(histErr.message);
    const rows = (recent ?? []).slice().reverse();

    // Only the run for the guest's newest message answers; and if anyone at
    // the hotel has already replied after it, there is nothing to add.
    const last = rows[rows.length - 1];
    if (!last || last.direction !== "inbound") return "skipped";
    if (ref.providerMsgId && last.provider_msg_id && last.provider_msg_id !== ref.providerMsgId) return "skipped";

    const history = buildHistory(rows);
    if (history.length === 0) return "skipped";
    const lastGuestText = history[history.length - 1].content;

    const pauseUntil = () => new Date(Date.now() + Math.max(1, bot.pause_hours) * 3600_000).toISOString();
    const handOver = async (handoff: Handoff, text: string | null, chosen?: ReplyResult["chosen"]) => {
      await admin.from("contacts").update({ bot_paused_until: pauseUntil(), bot_handoff_reason: handoff.summary || handoff.reason }).eq("id", ref.contactId);
      await notifyStaff(settings, contact!, handoff, lastGuestText).catch((e) => logger.warn("bot", "staff notification failed", { error: (e as Error).message }));
      // The pause set just above is the assistant's own, so it must not stop the pictures.
      await deliver(text, chosen, false);
      return "handed_off" as const;
    };
    const send = async (text: string) => {
      const res = await sendWhatsAppText(contact!.phone, text);
      await admin.from("messages").insert({
        contact_id: ref.contactId,
        direction: "outbound",
        channel: "whatsapp",
        status: res.ok ? "sent" : "failed",
        body: res.ok ? text : `${text}\n\n[error: ${res.error}]`,
        provider_msg_id: res.messageId,
        sent_at: new Date().toISOString(),
        sent_by: "bot",
      });
      if (!res.ok) throw new Error(`WhatsApp send failed: ${res.error}`);
    };

    // The text first, on its own, so a picture that fails cannot lose it.
    const deliver = async (text: string | null, chosen: ReplyResult["chosen"] | undefined, stopIfStaffReply: boolean) => {
      if (text) await send(text);
      if (!chosen || chosen.pictures.length === 0) return;
      // All rows carry the time of the reply: a guest who writes while the
      // pictures are going out must still be the newest message, and be answered.
      const at = Date.now();
      let sent = 0;
      for (const [i, p] of Array.from(chosen.pictures.entries())) {
        if (stopIfStaffReply && i > 0) {
          const now = await loadContact();
          if (!now || isPaused(now.bot_paused_until)) return;
        }
        const caption = p.caption[chosen.language];
        const res = await sendWhatsAppImage(contact!.phone, p.url, caption);
        if (res.ok) sent++;
        else logger.warn("bot", "picture not sent", { picture: p.id, error: res.error });
        const record = pictureRecord(caption, p.url);
        await admin.from("messages").insert({
          contact_id: ref.contactId,
          direction: "outbound",
          channel: "whatsapp",
          status: res.ok ? "sent" : "failed",
          body: res.ok ? record : `${record}\n\n[error: ${res.error}]`,
          provider_msg_id: res.messageId,
          sent_at: new Date(at + i).toISOString(),
          sent_by: "bot",
        });
      }
      if (sent === 0) await send(picturesFallbackText(chosen.pictures, chosen.language, appOrigin()));
    };

    // Daily cap: a long back-and-forth is a sign a person should step in.
    const dayAgo = Date.now() - 86400_000;
    // Pictures belong to the reply they came with and are not counted.
    const botReplies = rows.filter((m) => m.sent_by === "bot" && !parsePictureRecord(m.body) && m.sent_at && new Date(m.sent_at).getTime() > dayAgo).length;
    if (botReplies >= bot.max_replies_per_day) {
      return await handOver({ reason: "other", summary: "The assistant reached its daily reply limit for this guest." }, HANDOFF_FALLBACK_TEXT);
    }

    const { system, deps } = await loadKnowledge(settings, {
      onStopOffers: () => stopOffers(admin, ref.contactId),
      onGroupRequest: (request) => notifyGroupRequest(settings, contact!, request),
    });
    const result = await generateReply({ system, today: muscatToday(), history, deps, create: opts.create ?? createMessage() });
    logger.info("bot", "reply generated", { outcome: result.outcome, handoff: result.handoff?.reason ?? null, pictures: result.chosen.pictures.map((p) => p.id), model: result.model, ...result.usage });

    // Staff may have stepped in while the reply was being written.
    contact = await loadContact();
    if (!contact || isPaused(contact.bot_paused_until)) return "skipped";

    if (result.handoff) return await handOver(result.handoff, result.text ?? HANDOFF_FALLBACK_TEXT, result.chosen);
    if (!result.text && result.chosen.pictures.length === 0) {
      return await handOver({ reason: "other", summary: `The assistant could not answer (${result.outcome.replace(/_/g, " ")}).` }, HANDOFF_FALLBACK_TEXT);
    }
    await deliver(result.text, result.chosen, true);
    return "replied";
  } catch (e) {
    logger.error("bot", "assistant reply failed", { contact_id: ref.contactId, error: (e as Error).message });
    return "failed";
  }
}
