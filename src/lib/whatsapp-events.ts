import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";
import type { InboundRef } from "@/lib/bot/respond";
import { stopOffers } from "@/lib/marketing-consent";
import { photoPlaceholder } from "@/lib/inbox/guest-photo";
import { readOptOut } from "@/lib/opt-out";
import { fromWaId } from "@/lib/phone";

// What happens to a WhatsApp webhook event once its signature is verified —
// the same for both providers. The Cloud API route passes Meta's payload
// through; the YCloud route converts its events to these shapes first
// (src/lib/ycloud/webhook.ts).

type Admin = ReturnType<typeof createAdminClient>;

// ---------------------------------------------------------------------------
// Minimal event shapes (Meta sends much more; we only read what we need).
// ---------------------------------------------------------------------------
export interface WaMessage {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string };
  /** `link` comes from YCloud only; the Cloud API sends an id instead. */
  image?: { caption?: string; link?: string };
  interactive?: {
    type?: string;
    button_reply?: { title?: string };
    list_reply?: { title?: string };
  };
}

export interface WaStatusError {
  code?: number;
  title?: string;
  message?: string;
  error_data?: { details?: string };
}

export interface WaStatus {
  id?: string;
  status?: string;
  errors?: WaStatusError[];
}

export interface WaValue {
  messaging_product?: string;
  metadata?: { display_phone_number?: string; phone_number_id?: string };
  contacts?: { profile?: { name?: string } }[];
  messages?: WaMessage[];
  statuses?: WaStatus[];
}

const ANSWERABLE_TYPES = new Set(["text", "button", "interactive", "image", "audio", "video", "document", "location", "contacts"]);

const RECEIPT_STATUSES = ["sent", "delivered", "read", "failed"];

// Receipt statuses only ever move a log row forward (sent → delivered → read);
// a late "sent" receipt must not downgrade a row already marked "delivered".
const LOG_RECEIPT_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 };

function statusesBelow(status: string): string[] {
  const rank = LOG_RECEIPT_RANK[status] ?? 0;
  return Object.keys(LOG_RECEIPT_RANK).filter((k) => LOG_RECEIPT_RANK[k] < rank);
}

/**
 * Store one change of a webhook: inbound messages go to the inbox (and refresh
 * the guest's 24h window), receipts update the statuses of what we sent.
 * Returns the messages the assistant may answer. Throws on database errors —
 * storing is idempotent, so a provider that redelivers can simply retry.
 */
export async function processWhatsAppValue(admin: Admin, value: WaValue): Promise<InboundRef[]> {
  const answerable: InboundRef[] = [];
  for (const msg of value.messages ?? []) {
    const ref = await handleInboundMessage(admin, value, msg);
    if (ref) answerable.push(ref);
  }
  const statuses = value.statuses ?? [];
  if (statuses.length > 0) {
    await updateInboxStatuses(admin, statuses);
    // Booking-engine message log (bk_message_log) — same receipts, keyed by
    // provider_message_id. Failed receipts keep Meta's error title.
    await updateBookingMessageLog(admin, statuses);
  }
  return answerable;
}

/** Delivery receipts → `messages`, grouped so a batch costs at most one UPDATE per status value. */
async function updateInboxStatuses(admin: Admin, statuses: WaStatus[]): Promise<void> {
  const byStatus = new Map<string, string[]>();
  for (const s of statuses) {
    const status = s?.status;
    if (!s?.id || !status || !RECEIPT_STATUSES.includes(status)) continue;
    byStatus.set(status, [...(byStatus.get(status) ?? []), s.id]);
  }
  for (const [status, ids] of Array.from(byStatus.entries())) {
    if (status === "failed") {
      await admin.from("messages").update({ status }).in("provider_msg_id", ids);
      continue;
    }
    // Receipts can arrive out of order: never move a row backwards.
    const lower = statusesBelow(status);
    if (lower.length === 0) continue;
    await admin.from("messages").update({ status }).in("provider_msg_id", ids).in("status", lower);
  }
}

async function updateBookingMessageLog(
  admin: Admin,
  statuses: WaStatus[]
): Promise<void> {
  const failed: { id: string; error: string }[] = [];
  const byStatus = new Map<string, string[]>();
  for (const s of statuses) {
    const status = s?.status;
    if (!s?.id || !status || !RECEIPT_STATUSES.includes(status)) continue;
    if (status === "failed") {
      const e = s.errors?.[0];
      const error =
        [e?.title, e?.message, e?.error_data?.details]
          .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
          .join(" — ") || "Delivery failed";
      failed.push({ id: s.id, error: e?.code ? `(#${e.code}) ${error}` : error });
      continue;
    }
    const ids = byStatus.get(status) ?? [];
    ids.push(s.id);
    byStatus.set(status, ids);
  }

  for (const [status, ids] of Array.from(byStatus.entries())) {
    const lower = statusesBelow(status);
    if (lower.length === 0) continue; // "sent" is what the dispatcher already wrote
    await admin
      .from("bk_message_log")
      .update({ status })
      .in("provider_message_id", ids)
      .in("status", lower);
  }
  for (const f of failed) {
    await admin
      .from("bk_message_log")
      .update({ status: "failed", error: f.error })
      .eq("provider_message_id", f.id);
  }
}

async function handleInboundMessage(
  admin: Admin,
  value: WaValue,
  msg: WaMessage
): Promise<InboundRef | null> {
  const phone = fromWaId(msg.from ?? "");
  if (!phone) return null;

  // Webhooks are redelivered — the same message id must never be stored twice.
  if (msg.id) {
    const { data: dup } = await admin
      .from("messages")
      .select("id")
      .eq("provider_msg_id", msg.id)
      .limit(1)
      .maybeSingle();
    if (dup) return null;
  }

  const now = new Date().toISOString();

  // Find-or-create the contact; an inbound message always refreshes the
  // 24h customer-service window (last_inbound_at).
  const { data: existing, error: findErr } = await admin
    .from("contacts")
    .select("id")
    .eq("phone", phone)
    .maybeSingle();
  if (findErr) throw findErr;

  let contactId: string;
  if (existing) {
    contactId = existing.id;
    await admin
      .from("contacts")
      .update({ last_inbound_at: now })
      .eq("id", contactId);
  } else {
    const name = value.contacts?.[0]?.profile?.name || phone;
    const { data: inserted, error: insErr } = await admin
      .from("contacts")
      .insert({
        name,
        phone,
        lang: "ar",
        consent: false,
        last_inbound_at: now,
      })
      .select("id")
      .single();
    if (insErr?.code === "23505") {
      // Lost a concurrent-create race (phone is unique) — reuse the winner.
      const { data: winner } = await admin
        .from("contacts")
        .select("id")
        .eq("phone", phone)
        .single();
      if (!winner) throw insErr;
      contactId = winner.id;
      await admin
        .from("contacts")
        .update({ last_inbound_at: now })
        .eq("id", contactId);
    } else if (insErr || !inserted) {
      throw insErr ?? new Error("contact_insert_failed");
    } else {
      contactId = inserted.id;
    }
  }

  // Extract a text body for the supported message types.
  let body: string;
  // What the guest wrote, for the request to stop offers below.
  let written: string | null = null;
  switch (msg.type) {
    case "text":
      body = msg.text?.body ?? "[text]";
      break;
    case "button":
      body = msg.button?.text ?? "[button]";
      break;
    case "interactive":
      body =
        msg.interactive?.button_reply?.title ??
        msg.interactive?.list_reply?.title ??
        "[interactive]";
      break;
    case "image":
      // The file follows: the webhook fetches it (lib/inbox/save-photo.ts).
      body = photoPlaceholder(msg.image?.caption);
      written = msg.image?.caption ?? "";
      break;
    default:
      body = `[${msg.type ?? "unknown"}]`;
  }

  const ts = Number(msg.timestamp);
  const sentAt =
    Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : now;

  // A request to stop offers revokes marketing consent. Written before the
  // message itself: if either write fails the provider delivers the event again,
  // and a stored message would make that second try end early.
  const { optOut, only } = readOptOut(written ?? body);
  if (optOut) await stopOffers(admin, contactId, now);

  const { error: storeErr } = await admin.from("messages").insert({
    contact_id: contactId,
    direction: "inbound",
    channel: "whatsapp",
    status: "received",
    body,
    provider_msg_id: msg.id ?? null,
    sent_at: sentAt,
  });
  if (storeErr) throw storeErr;

  // What the assistant may answer: things a guest wrote or sent. Not bare
  // opt-outs (a reply to "STOP" would be unwelcome), reactions, stickers or system events.
  if (only || !ANSWERABLE_TYPES.has(msg.type ?? "")) return null;
  return { contactId, providerMsgId: msg.id ?? null };
}
