import { NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { getSettings, updateSetting } from "@/lib/bk/settings";
import { whatsappEnv, type WhatsAppEnv } from "@/lib/whatsapp-env";
import { forwardWebhook, signWebhookBody, splitWebhookPayload, type SplitResult } from "@/lib/whatsapp-forward";
import { processWhatsAppValue, type WaValue } from "@/lib/whatsapp-events";
import { waitUntil } from "@vercel/functions";
import { respondToInbound, type InboundRef } from "@/lib/bot/respond";

// Meta WhatsApp Cloud API webhook.
// GET  = subscription verification handshake.
// POST = inbound messages + delivery status receipts. Must ACK 200 fast and
//        never throw — Meta retries + eventually disables slow/erroring hooks.

export const dynamic = "force-dynamic";
// Relaying to the other app sharing this number can take a few seconds, and the
// WhatsApp assistant (src/lib/bot) writes its reply after the ACK has gone out
// (waitUntil), so the function may outlive the response by up to a minute.
export const maxDuration = 60;

// The event shapes and their processing are shared with the YCloud webhook:
// src/lib/whatsapp-events.ts.
interface WaPayload {
  entry?: { id?: string; changes?: { value?: WaValue }[] }[];
}

/**
 * Every WhatsApp webhook names the WhatsApp Business Account in `entry.id`.
 * When no account id is configured yet, remember the one that carries our
 * phone number so the setup page's template step works without anyone
 * looking it up in Meta. One settings read per request; writes only once.
 */
async function learnBusinessAccountId(
  admin: ReturnType<typeof createAdminClient>,
  payload: WaPayload,
  env: WhatsAppEnv
): Promise<void> {
  if (env.businessAccountId || !env.phoneNumberId) return;
  const entry = (payload.entry ?? []).find(
    (e) =>
      /^\d{6,}$/.test(String(e?.id ?? "")) &&
      (e.changes ?? []).some((c) => c?.value?.metadata?.phone_number_id === env.phoneNumberId)
  );
  if (!entry?.id) return;
  const settings = await getSettings();
  if (settings.messaging.whatsapp_business_account_id) return;
  await updateSetting("messaging", { whatsapp_business_account_id: String(entry.id) }, null);
  logger.info("whatsapp.webhook", "learned WhatsApp Business Account id from webhook", { waba_id: String(entry.id) });
  void admin; // settings helpers create their own client; kept for symmetry with the other handlers
}

// ---------------------------------------------------------------------------
// GET — Meta verification handshake.
// ---------------------------------------------------------------------------
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  // WHATSAPP_VERIFY_TOKEN, or WHATSAPP_WEBHOOK_VERIFY_TOKEN when the variables
  // are shared with the SAAS project (see src/lib/whatsapp-env.ts).
  const expected = whatsappEnv().verifyToken;
  if (mode === "subscribe" && expected && token === expected) {
    return new Response(challenge ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

// ---------------------------------------------------------------------------
// POST — inbound messages + status receipts.
// ---------------------------------------------------------------------------
export async function POST(req: Request) {
  const raw = await req.text();

  // Signature verification is MANDATORY: this public endpoint mutates consent
  // and the 24h window with the service role, so it fails closed when
  // WHATSAPP_APP_SECRET is missing rather than accepting forged payloads.
  const env = whatsappEnv();
  const secret = env.appSecret;
  if (!secret) {
    return NextResponse.json(
      { error: "webhook_not_configured (WHATSAPP_APP_SECRET)" },
      { status: 503 }
    );
  }
  const header = req.headers.get("x-hub-signature-256") ?? "";
  const expected =
    "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }

  let payload: WaPayload | null = null;
  try {
    payload = JSON.parse(raw) as WaPayload;
  } catch {
    // Unparseable body — ACK anyway so Meta doesn't retry forever.
    return NextResponse.json({ received: true });
  }

  // The number is shared with another app (SAAS): Meta delivers everything
  // here, so hand that app its admins' messages and every receipt, and keep
  // guest conversations out of its bot (see src/lib/whatsapp-forward.ts).
  const received: WaPayload = payload ?? {};
  const split: SplitResult<WaPayload> = env.forwardUrl
    ? splitWebhookPayload(received, new Set(env.forwardSenders))
    : { local: received, forward: null, forwardedMessages: 0, forwardedStatuses: 0 };

  const toAnswer = new Map<string, InboundRef>();
  try {
    const admin = createAdminClient();

    await learnBusinessAccountId(admin, received, env).catch((err) =>
      logger.warn("whatsapp.webhook", "could not store the account id", { error: (err as Error).message })
    );

    for (const entry of split.local.entry ?? []) {
      for (const change of entry?.changes ?? []) {
        const value = change?.value;
        if (!value || value.messaging_product !== "whatsapp") continue;

        // Inbound messages → inbox (the assistant, when switched on, answers
        // after the ACK, see below); receipts → message statuses.
        for (const ref of await processWhatsAppValue(admin, value)) {
          toAnswer.set(ref.contactId, ref); // newest message per guest
        }
      }
    }
  } catch (err) {
    // Never bubble errors back to Meta — log and ACK.
    console.error("WhatsApp webhook processing failed:", err);
  }

  // The assistant replies in the background: Meta gets its 200 immediately and
  // a slow answer can never cause a webhook retry. respondToInbound never throws.
  for (const ref of Array.from(toAnswer.values())) {
    waitUntil(respondToInbound(ref));
  }

  if (env.forwardUrl && split.forward) {
    const body = JSON.stringify(split.forward);
    const outcome = await forwardWebhook({
      url: env.forwardUrl,
      body,
      signature: signWebhookBody(body, secret),
      timeoutMs: 8000,
    });
    const meta = {
      messages: split.forwardedMessages,
      statuses: split.forwardedStatuses,
      status: outcome.status,
      ms: outcome.ms,
    };
    if (outcome.ok) logger.info("whatsapp.forward", "relayed to partner app", meta);
    else logger.warn("whatsapp.forward", "relay not acknowledged", { ...meta, error: outcome.error });
  }

  return NextResponse.json({ received: true });
}
