import { NextResponse } from "next/server";
import { waitUntil } from "@vercel/functions";
import { createAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { getSettings } from "@/lib/bk/settings";
import { fromWaId } from "@/lib/phone";
import { ycloudEnv } from "@/lib/whatsapp-env";
import { photoPlaceholder } from "@/lib/inbox/guest-photo";
import { savePhoto } from "@/lib/inbox/save-photo";
import { processWhatsAppValue } from "@/lib/whatsapp-events";
import { EXTERNAL_ID_PREFIX } from "@/lib/ycloud/client";
import { inboundToValue, outboundToStatuses, verifyYCloudSignature, type YCloudEvent, type YCloudOutboundMessage } from "@/lib/ycloud/webhook";
import { respondToInbound } from "@/lib/bot/respond";

// YCloud webhook: guests' messages, delivery receipts, and replies staff typed
// in YCloud's own inbox. Subscribe the endpoint to exactly
//   whatsapp.inbound_message.received
//   whatsapp.message.updated
//
// Unlike Meta, YCloud redelivers an event that got a non-2xx answer for a few
// hours, and storing is idempotent — so a database error answers 500 and the
// guest's message is not lost.

export const dynamic = "force-dynamic";
// The assistant answers, and photos are fetched, after the response has gone out (waitUntil).
export const maxDuration = 60;

type Admin = ReturnType<typeof createAdminClient>;

/**
 * A message that left the hotel's number but not through this app: a reply
 * from YCloud's inbox. Put it in the guest's conversation, and keep the
 * assistant quiet there like any staff reply. Only for guests we know, and
 * only on "sent", which YCloud reports once per message.
 */
async function recordStaffReply(admin: Admin, m: YCloudOutboundMessage): Promise<void> {
  if (m.status !== "sent" || (m.externalId ?? "").startsWith(EXTERNAL_ID_PREFIX)) return;
  const ids = [m.wamid, m.id].filter((v): v is string => Boolean(v));
  const phone = fromWaId(m.to ?? "");
  if (!phone || ids.length === 0) return;

  const { data: known, error: knownErr } = await admin.from("messages").select("id").in("provider_msg_id", ids).limit(1).maybeSingle();
  if (knownErr) throw knownErr;
  if (known) return;
  const { data: contact, error: contactErr } = await admin.from("contacts").select("id").eq("phone", phone).maybeSingle();
  if (contactErr) throw contactErr;
  if (!contact) return;

  const { error } = await admin.from("messages").insert({
    contact_id: contact.id,
    direction: "outbound",
    channel: "whatsapp",
    status: "sent",
    body: m.type === "text" && m.text?.body ? m.text.body : m.type === "image" ? photoPlaceholder(m.image?.caption) : `[${m.type ?? "message"}]`,
    provider_msg_id: ids[0],
    sent_at: m.sendTime ?? m.createTime ?? new Date().toISOString(),
  });
  if (error) throw error;
  if (m.type === "image" && m.image?.link) waitUntil(savePhoto(admin, ids[0], m.image.link));

  // Templates are campaigns, not a person answering.
  if (m.type === "template") return;
  const { bot } = await getSettings();
  if (!bot.enabled) return;
  const until = new Date(Date.now() + Math.max(1, bot.pause_hours) * 3600_000).toISOString();
  await admin.from("contacts").update({ bot_paused_until: until }).eq("id", contact.id);
}

export async function POST(req: Request) {
  const raw = await req.text();
  const env = ycloudEnv();

  // Fails closed: this public endpoint writes to the inbox and to consent.
  if (!env.webhookSecret || !env.from) {
    return NextResponse.json({ error: "webhook_not_configured (YCLOUD_WEBHOOK_SECRET / YCLOUD_WHATSAPP_NUMBER)" }, { status: 503 });
  }
  if (!verifyYCloudSignature(req.headers.get("ycloud-signature"), raw, env.webhookSecret)) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }

  let event: YCloudEvent;
  try {
    event = JSON.parse(raw) as YCloudEvent;
  } catch {
    return NextResponse.json({ received: true }); // retrying cannot help
  }

  try {
    const inbound = event.type === "whatsapp.inbound_message.received" ? event.whatsappInboundMessage : undefined;
    const outbound = event.type === "whatsapp.message.updated" ? event.whatsappMessage : undefined;

    // One YCloud account can hold several numbers: only the hotel's counts.
    if (inbound && fromWaId(inbound.to ?? "") === env.from) {
      const admin = createAdminClient();
      const refs = await processWhatsAppValue(admin, inboundToValue(inbound));
      // Also on a redelivery: a photo that is already there is left alone.
      const photoOf = inbound.wamid ?? inbound.id;
      if (inbound.type === "image" && inbound.image?.link && photoOf) waitUntil(savePhoto(admin, photoOf, inbound.image.link));
      // respondToInbound never throws, and does nothing while the assistant is off.
      for (const ref of refs) waitUntil(respondToInbound(ref));
    } else if (outbound && (!outbound.from || fromWaId(outbound.from) === env.from)) {
      const admin = createAdminClient();
      await recordStaffReply(admin, outbound);
      await processWhatsAppValue(admin, { messaging_product: "whatsapp", statuses: outboundToStatuses(outbound) });
    }
  } catch (err) {
    logger.error("ycloud.webhook", "processing failed — YCloud will retry", { event: event.id, type: event.type, error: (err as Error).message });
    return NextResponse.json({ error: "processing_failed" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
