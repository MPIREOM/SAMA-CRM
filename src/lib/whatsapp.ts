import "server-only";

import { toWaId } from "@/lib/phone";
import type { WaTemplateComponent } from "@/lib/messaging/meta-template-model";
import { whatsappNotConfiguredMessage, whatsappProvider, whatsappSendConfigured } from "@/lib/whatsapp-env";
import { ycloudSend } from "@/lib/ycloud/client";

// WhatsApp send helpers. SERVER ONLY. Two providers, chosen by the environment
// (src/lib/whatsapp-env.ts): YCloud when YCLOUD_API_KEY is set, otherwise
// Meta's Cloud API (WHATSAPP_ACCESS_TOKEN + WHATSAPP_PHONE_NUMBER_ID).

const GRAPH_VERSION = "v20.0";

interface WaSendResult {
  ok: boolean;
  messageId: string | null;
  error: string | null;
}

/** The parts of a message both providers share (YCloud mirrors Meta's shapes). */
type WaMessageContent =
  | { type: "text"; text: { preview_url: boolean; body: string } }
  | { type: "image"; image: { link: string; caption?: string } }
  | { type: "template"; template: { name: string; language: { code: string }; components?: WaTemplateComponent[] } };

/** YCloud's one difference: button indexes are numbers, Meta's are strings. */
function toYCloudContent(content: WaMessageContent): { type: WaMessageContent["type"] } & Record<string, unknown> {
  if (content.type !== "template" || !content.template.components) return content;
  const components = content.template.components.map((c) => (c.index === undefined ? c : { ...c, index: Number(c.index) }));
  return { type: "template", template: { ...content.template, components } };
}

async function waPost(phone: string, content: WaMessageContent): Promise<WaSendResult> {
  if (!whatsappSendConfigured()) {
    return { ok: false, messageId: null, error: whatsappNotConfiguredMessage() };
  }
  if (whatsappProvider() === "ycloud") return ycloudSend(phone, toYCloudContent(content));
  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: toWaId(phone),
    ...content,
  };
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        cache: "no-store",
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      messages?: { id?: string }[];
    };
    if (!res.ok) {
      return {
        ok: false,
        messageId: null,
        error: data?.error?.message ?? `WhatsApp API error (HTTP ${res.status})`,
      };
    }
    return { ok: true, messageId: data?.messages?.[0]?.id ?? null, error: null };
  } catch (e) {
    return { ok: false, messageId: null, error: (e as Error).message };
  }
}

/**
 * Free-form text message — ONLY valid inside the 24h customer-service window
 * (i.e. within 24h of the guest's last inbound message). Callers must check.
 */
export async function sendWhatsAppText(
  phone: string,
  body: string
): Promise<WaSendResult> {
  return waPost(phone, {
    type: "text",
    text: { preview_url: true, body },
  });
}

/**
 * One picture with its caption ("" = none) — like free text, only inside the 24h window.
 * WhatsApp downloads `link` itself: a public JPEG or PNG of at most 5 MB.
 */
export async function sendWhatsAppImage(phone: string, link: string, caption: string): Promise<WaSendResult> {
  return waPost(phone, { type: "image", image: { link, ...(caption ? { caption: caption.slice(0, 1024) } : {}) } });
}

/**
 * Pre-approved template message — required OUTSIDE the 24h window.
 * `templateName` must exist and be APPROVED on the WhatsApp Business Account.
 * `bodyParams` fill the template's {{1}}, {{2}}, … placeholders in order.
 * Meta rejects text parameters containing newlines/tabs or 4+ consecutive
 * spaces, so params are collapsed to single-spaced text before sending.
 */
export async function sendWhatsAppTemplate(
  phone: string,
  templateName: string,
  langCode: string, // e.g. "ar" | "en" | "en_US"
  bodyParams: string[] = []
): Promise<WaSendResult> {
  bodyParams = bodyParams.map((p) => p.replace(/\s+/g, " ").trim());
  return waPost(phone, {
    type: "template",
    template: {
      name: templateName,
      language: { code: langCode },
      ...(bodyParams.length > 0
        ? {
            components: [
              {
                type: "body",
                parameters: bodyParams.map((text) => ({ type: "text", text })),
              },
            ],
          }
        : {}),
    },
  });
}

/**
 * Template message with full components (media header, body variables,
 * dynamic URL buttons) — what campaigns send. Text parameters are collapsed
 * to single-spaced text like `sendWhatsAppTemplate`.
 */
export async function sendWhatsAppTemplateComponents(
  phone: string,
  templateName: string,
  langCode: string,
  components: WaTemplateComponent[]
): Promise<WaSendResult> {
  const cleaned = components.map((c) => ({
    ...c,
    parameters: c.parameters.map((p) => (p.type === "text" ? { ...p, text: p.text.replace(/\s+/g, " ").trim() || "-" } : p)),
  }));
  return waPost(phone, {
    type: "template",
    template: {
      name: templateName,
      language: { code: langCode },
      ...(cleaned.length > 0 ? { components: cleaned } : {}),
    },
  });
}
