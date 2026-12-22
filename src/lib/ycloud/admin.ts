import "server-only";

import { fromWaId } from "@/lib/phone";
import { ycloudEnv } from "@/lib/whatsapp-env";
import type { MetaComponent, MetaTemplateSummary } from "@/lib/messaging/meta-template-model";
import { ycloudRequest, type YCloudResult } from "./client";

// YCloud management calls: the hotel's number and the message templates. Used
// by src/lib/whatsapp-admin.ts, which gives the setup, Templates and campaign
// pages one interface over both providers.
//
// Two differences from Meta's API: a template is addressed by account + name +
// language (its Meta id is only informative), and the sample of a media header
// is a public URL (`header_url`) instead of an upload handle.

export interface YCloudNumber {
  phoneNumber: string | null;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  qualityRating: string | null;
  /** CONNECTED once the number can send. */
  status: string | null;
  messagingLimit: string | null;
  wabaId: string | null;
}

interface Page<T> {
  length?: number;
  items?: T[];
}

/** Read every page (100 per page, YCloud's maximum). */
async function listAll<T>(path: string, query: Record<string, string>): Promise<YCloudResult<T[]>> {
  const out: T[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await ycloudRequest<Page<T>>(path, { query: { ...query, page: String(page), limit: "100" } });
    if (!r.ok) return r;
    const items = r.data.items ?? [];
    out.push(...items);
    if (items.length < 100) break;
  }
  return { ok: true, data: out };
}

/** The configured number as YCloud holds it — also how the WhatsApp Business Account id is found. */
export async function ycloudNumber(): Promise<YCloudResult<YCloudNumber>> {
  const { from } = ycloudEnv();
  if (!from) return { ok: false, error: "YCLOUD_WHATSAPP_NUMBER is not set", status: null };
  const r = await listAll<Partial<YCloudNumber>>("whatsapp/phoneNumbers", {});
  if (!r.ok) return r;
  const n = r.data.find((p) => fromWaId(p.phoneNumber ?? "") === from);
  if (!n) return { ok: false, error: `${from} is not connected in this YCloud account yet`, status: null };
  return {
    ok: true,
    data: {
      phoneNumber: n.phoneNumber ?? null,
      displayPhoneNumber: n.displayPhoneNumber ?? n.phoneNumber ?? null,
      verifiedName: n.verifiedName ?? null,
      qualityRating: n.qualityRating ?? null,
      status: n.status ?? null,
      messagingLimit: n.messagingLimit ?? null,
      wabaId: n.wabaId ?? null,
    },
  };
}

type YCloudComponent = Omit<MetaComponent, "example"> & {
  example?: { header_text?: string[]; header_url?: string[]; body_text?: string[][] };
};

export interface YCloudTemplate {
  officialTemplateId?: string;
  name?: string;
  language?: string;
  category?: string;
  status?: string;
  reason?: string;
  qualityRating?: string;
  components?: YCloudComponent[];
}

/** Our components keep the header sample in `header_handle`; for YCloud that value is a URL. */
export function toYCloudComponents(components: MetaComponent[]): YCloudComponent[] {
  return components.map((c) => {
    const handle = c.example?.header_handle;
    if (!handle) return c as YCloudComponent;
    const { header_handle: _dropped, ...rest } = c.example!;
    return { ...c, example: { ...rest, header_url: handle } };
  });
}

export function fromYCloudComponents(components: YCloudComponent[] | undefined): MetaComponent[] {
  return (components ?? []).map((c) => {
    const url = c.example?.header_url;
    if (!url) return c as MetaComponent;
    const { header_url: _dropped, ...rest } = c.example!;
    return { ...c, example: { ...rest, header_handle: url } };
  });
}

export function ycloudTemplateSummary(t: YCloudTemplate): MetaTemplateSummary {
  return {
    id: String(t.officialTemplateId ?? ""),
    name: t.name ?? "",
    language: t.language ?? "",
    status: t.status ?? "UNKNOWN",
    category: t.category ?? null,
    correctCategory: null,
    rejectedReason: t.reason && t.reason !== "NONE" ? t.reason : null,
    qualityScore: t.qualityRating && t.qualityRating !== "UNKNOWN" ? t.qualityRating : null,
    components: fromYCloudComponents(t.components),
  };
}

export async function ycloudListTemplates(wabaId: string): Promise<YCloudResult<MetaTemplateSummary[]>> {
  const r = await listAll<YCloudTemplate>("whatsapp/templates", { "filter.wabaId": wabaId });
  if (!r.ok) return r;
  return { ok: true, data: r.data.filter((t) => t.status !== "DELETED").map(ycloudTemplateSummary) };
}

export async function ycloudCreateTemplate(
  wabaId: string,
  input: { name: string; language: string; category: string; components: MetaComponent[] }
): Promise<YCloudResult<MetaTemplateSummary>> {
  const r = await ycloudRequest<YCloudTemplate>("whatsapp/templates", {
    method: "POST",
    json: { wabaId, name: input.name, language: input.language, category: input.category, components: toYCloudComponents(input.components) },
  });
  return r.ok ? { ok: true, data: ycloudTemplateSummary(r.data) } : r;
}

const templatePath = (...parts: string[]) => `whatsapp/templates/${parts.map(encodeURIComponent).join("/")}`;

export async function ycloudEditTemplate(wabaId: string, name: string, language: string, components: MetaComponent[]): Promise<YCloudResult<MetaTemplateSummary>> {
  const r = await ycloudRequest<YCloudTemplate>(templatePath(wabaId, name, language), { method: "PATCH", json: { components: toYCloudComponents(components) } });
  return r.ok ? { ok: true, data: ycloudTemplateSummary(r.data) } : r;
}

/** One language, or every language of the name when `language` is null. */
export async function ycloudDeleteTemplate(wabaId: string, name: string, language: string | null): Promise<YCloudResult<unknown>> {
  return ycloudRequest(language ? templatePath(wabaId, name, language) : templatePath(wabaId, name), { method: "DELETE" });
}

/** The events the webhook route handles — what the endpoint in YCloud must be subscribed to. */
export const YCLOUD_WEBHOOK_EVENTS = ["whatsapp.inbound_message.received", "whatsapp.message.updated"] as const;

export interface YCloudEndpointStatus {
  found: boolean;
  /** active | disabled | pending (pending = YCloud stopped delivering after failures). */
  status: string | null;
  missingEvents: string[];
}

/** Is this deployment's webhook address registered in the YCloud account, active, with the right events? */
export async function ycloudEndpointStatus(url: string): Promise<YCloudResult<YCloudEndpointStatus>> {
  const r = await listAll<{ url?: string; enabledEvents?: string[]; status?: string }>("webhookEndpoints", {});
  if (!r.ok) return r;
  const matches = r.data.filter((e) => (e.url ?? "").replace(/\/+$/, "") === url);
  const e = matches.find((m) => m.status === "active") ?? matches[0];
  return {
    ok: true,
    data: {
      found: Boolean(e),
      status: e?.status ?? null,
      missingEvents: YCLOUD_WEBHOOK_EVENTS.filter((name) => !(e?.enabledEvents ?? []).includes(name)),
    },
  };
}
