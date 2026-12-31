import { createHmac, timingSafeEqual } from "node:crypto";
import type { WaMessage, WaStatus, WaValue } from "@/lib/whatsapp-events";

// YCloud webhook events → the Cloud API shapes the inbox code already handles.
// Pure module (no env, no I/O) so it can be unit-tested.

const TOLERANCE_SECONDS = 300;

/**
 * `YCloud-Signature: t=<unix seconds>,s=<hex>` — HMAC-SHA256 of
 * "<t>.<raw body>" with the endpoint's secret. Old timestamps are refused so a
 * captured request cannot be replayed later.
 */
export function verifyYCloudSignature(header: string | null, rawBody: string, secret: string, nowMs: number = Date.now()): boolean {
  if (!header) return false;
  let t: string | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t") {
      if (t !== null) return false;
      t = value;
    } else if (key === "s") signatures.push(value);
  }
  if (!t || !/^\d+$/.test(t)) return false;
  if (Math.abs(nowMs / 1000 - Number(t)) > TOLERANCE_SECONDS) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest();
  return signatures.some((s) => /^[a-f0-9]{64}$/i.test(s) && timingSafeEqual(Buffer.from(s, "hex"), expected));
}

export interface YCloudInboundMessage extends Omit<WaMessage, "id" | "timestamp"> {
  id?: string;
  wamid?: string;
  to?: string;
  sendTime?: string;
  customerProfile?: { name?: string };
}

export interface YCloudOutboundMessage {
  id?: string;
  wamid?: string;
  externalId?: string;
  from?: string;
  to?: string;
  type?: string;
  text?: { body?: string };
  image?: { link?: string; caption?: string };
  status?: string;
  sendTime?: string;
  createTime?: string;
  errorCode?: string;
  errorMessage?: string;
  whatsappApiError?: { code?: string | number; message?: string; error_data?: { details?: string } | null } | null;
}

export interface YCloudEvent {
  id?: string;
  type?: string;
  whatsappInboundMessage?: YCloudInboundMessage;
  whatsappMessage?: YCloudOutboundMessage;
}

/** A guest's message, as the Cloud API webhook would have delivered it. */
export function inboundToValue(m: YCloudInboundMessage): WaValue {
  const ms = m.sendTime ? Date.parse(m.sendTime) : NaN;
  return {
    messaging_product: "whatsapp",
    contacts: [{ profile: { name: m.customerProfile?.name } }],
    messages: [
      {
        id: m.wamid ?? m.id,
        from: m.from,
        type: m.type,
        text: m.text,
        button: m.button,
        interactive: m.interactive,
        image: m.image,
        ...(Number.isFinite(ms) ? { timestamp: String(Math.floor(ms / 1000)) } : {}),
      },
    ],
  };
}

/**
 * A status event, once per id the message is known by: we store the wamid, but
 * fall back to YCloud's own id when a send returned no wamid yet.
 */
export function outboundToStatuses(m: YCloudOutboundMessage): WaStatus[] {
  const ids = [m.wamid, m.id].filter((v): v is string => Boolean(v));
  const e = m.whatsappApiError;
  const code = Number(e?.code ?? m.errorCode);
  const errors =
    m.status === "failed"
      ? [
          {
            ...(Number.isFinite(code) ? { code } : {}),
            message: (e?.message ?? m.errorMessage ?? "Delivery failed").replace(/^\(#\d+\)\s*/, ""),
            ...(e?.error_data?.details ? { error_data: { details: e.error_data.details } } : {}),
          },
        ]
      : undefined;
  return Array.from(new Set(ids)).map((id) => ({ id, status: m.status, ...(errors ? { errors } : {}) }));
}
