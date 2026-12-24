import "server-only";

import { randomUUID } from "node:crypto";
import { ycloudEnv } from "@/lib/whatsapp-env";

// YCloud REST client: one request helper plus message sending. SERVER ONLY.
// Docs: https://docs.ycloud.com (API v2, X-API-Key header).
//
// Failures become `error` strings the rest of the app already understands:
// when Meta refused the message YCloud passes Meta's error through, and it is
// written as "(#<code>) <message>" exactly like the Cloud API's own errors, so
// the classification in messaging/providers/errors.ts applies unchanged.
// YCloud's own refusals read "YCloud <CODE>: <message> (HTTP <status>)".

const API = "https://api.ycloud.com/v2";
const TIMEOUT_MS = 20_000;

/**
 * Every message this app sends carries an externalId with this prefix. YCloud
 * echoes it in status events, so the webhook can tell our own sends from
 * replies staff typed in YCloud's inbox (see webhooks/ycloud).
 */
export const EXTERNAL_ID_PREFIX = "sama-crm:";

/** After this the outcome is unknown — see classifyWhatsAppError. */
export const YCLOUD_TIMEOUT_ERROR = "YCloud gave no answer in time — the message may have gone out";

interface WhatsAppApiError {
  message?: string;
  code?: string | number;
  error_user_msg?: string;
  error_data?: { details?: string } | null;
}

interface YCloudErrorBody {
  error?: { status?: number; code?: string; message?: string; whatsappApiError?: WhatsAppApiError | null };
}

export type YCloudResult<T> = { ok: true; data: T } | { ok: false; error: string; status: number | null };

/** "(#131026) Message undeliverable" — Meta's text usually carries the code already. */
export function metaErrorText(e: WhatsAppApiError | null | undefined): string | null {
  if (!e || (!e.message && e.code === undefined)) return null;
  const base = e.message ?? "WhatsApp error";
  const details = e.error_data?.details;
  const text = details && !base.includes(details) ? `${base} — ${details}` : base;
  return /\(#\d+\)/.test(text) || e.code === undefined ? text : `(#${e.code}) ${text}`;
}

export async function ycloudRequest<T>(
  path: string,
  init: { method?: "GET" | "POST" | "PATCH" | "DELETE"; query?: Record<string, string>; json?: unknown } = {}
): Promise<YCloudResult<T>> {
  const { apiKey } = ycloudEnv();
  if (!apiKey) return { ok: false, error: "YCLOUD_API_KEY is not set", status: null };
  const url = new URL(`${API}/${path.replace(/^\//, "")}`);
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v);
  try {
    const res = await fetch(url, {
      method: init.method ?? "GET",
      headers: { "X-API-Key": apiKey, ...(init.json !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => ({}))) as T & YCloudErrorBody;
    if (!res.ok) {
      const e = data?.error;
      const error =
        metaErrorText(e?.whatsappApiError) ??
        (e?.code ? `YCloud ${e.code}: ${e.message ?? "request refused"} (HTTP ${res.status})` : `YCloud API error (HTTP ${res.status})`);
      return { ok: false, error, status: res.status };
    }
    return { ok: true, data };
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === "TimeoutError" || name === "AbortError") return { ok: false, error: YCLOUD_TIMEOUT_ERROR, status: null };
    return { ok: false, error: (e as Error).message, status: null };
  }
}

export interface YCloudMessage {
  id?: string;
  wamid?: string;
  status?: string;
  errorCode?: string;
  errorMessage?: string;
  whatsappApiError?: WhatsAppApiError | null;
}

export interface YCloudSendResult {
  ok: boolean;
  /** WhatsApp's own id (wamid) when known, else YCloud's id; receipts match either. */
  messageId: string | null;
  error: string | null;
}

/**
 * Send one message now. `sendDirectly` answers after WhatsApp accepted or
 * refused it, so a template that is not approved fails here and not hours
 * later in a webhook. `payload` holds the type-specific part of the body.
 */
export async function ycloudSend(to: string, payload: { type: "text" | "image" | "template" } & Record<string, unknown>): Promise<YCloudSendResult> {
  const { from } = ycloudEnv();
  if (!from) return { ok: false, messageId: null, error: "WhatsApp through YCloud is not configured (YCLOUD_WHATSAPP_NUMBER)." };
  const r = await ycloudRequest<YCloudMessage>("whatsapp/messages/sendDirectly", {
    method: "POST",
    json: { from, to: to.startsWith("+") ? to : `+${to}`, externalId: `${EXTERNAL_ID_PREFIX}${randomUUID()}`, ...payload },
  });
  if (!r.ok) return { ok: false, messageId: null, error: r.error };
  const m = r.data;
  const messageId = m.wamid ?? m.id ?? null;
  if (m.status === "failed") {
    const error = metaErrorText(m.whatsappApiError) ?? (m.errorCode ? `(#${m.errorCode}) ${m.errorMessage ?? "Send failed"}` : (m.errorMessage ?? "YCloud could not send the message"));
    return { ok: false, messageId, error };
  }
  return { ok: true, messageId, error: null };
}
