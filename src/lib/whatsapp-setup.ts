import "server-only";

import type { MessageKind } from "@/lib/messaging/types";
import { metaTemplateDefinitions, templateBodyIssues } from "@/lib/messaging/templates/meta-templates";
import { MARKETING_PACK, MARKETING_PACK_NAMES } from "@/lib/messaging/templates/marketing-pack";
import { updateSetting } from "@/lib/bk/settings";
import { logger } from "@/lib/logger";
import { whatsappEnv, webhookCallbackUrl, withStoredAppId, withStoredBusinessAccountId, ycloudWebhookUrl } from "./whatsapp-env";
import {
  debugToken,
  discoverWabaId,
  getAppSubscriptions,
  getPhoneNumber,
  getPhoneWebhookConfig,
  getWabaSubscribedApps,
  listTemplates,
  type GraphResult,
  type TemplateStatus,
  type TokenInfo,
} from "./whatsapp-admin";
import { YCLOUD_WEBHOOK_EVENTS, ycloudEndpointStatus, ycloudNumber } from "./ycloud/admin";
import type { WhatsAppSetupStatus } from "@/components/admin/messaging/whatsapp-setup-types";

/** Every guest template name, defaults included (saved settings may predate a kind). */
function guestTemplateNames(names: Partial<Record<MessageKind, string>>): string[] {
  return Array.from(new Set(metaTemplateDefinitions(names).map((d) => d.name)));
}

/** The guest templates and the marketing pack next to what the account holds. */
function templateSections(
  templateNames: Partial<Record<MessageKind, string>>,
  templatesRes: GraphResult<TemplateStatus[]> | null,
  wabaId: string | null
): Pick<WhatsAppSetupStatus, "templates" | "marketing"> {
  const defs = metaTemplateDefinitions(templateNames);
  const found = templatesRes?.ok ? templatesRes.data : [];
  const rows = defs.map((d) => {
    const match = found.find((t) => t.name === d.name && t.language === d.language);
    return {
      kind: d.kind,
      name: d.name,
      language: d.language,
      id: match?.id ?? null,
      status: match?.status ?? "MISSING",
      category: match?.category ?? null,
      expectedCategory: d.category,
      correctCategory: match?.correctCategory ?? null,
      bodyMatches: match?.body == null ? null : match.body === d.body,
      rejectedReason: match?.rejectedReason ?? null,
      issues: templateBodyIssues(d),
    };
  });

  const marketingRows = MARKETING_PACK.flatMap((t) =>
    t.variants.map((v) => {
      const match = found.find((m) => m.name === t.name && m.language === v.language);
      return {
        name: t.name,
        title: t.title,
        language: v.language,
        id: match?.id ?? null,
        status: match?.status ?? "MISSING",
        category: match?.category ?? null,
        correctCategory: match?.correctCategory ?? null,
        rejectedReason: match?.rejectedReason ?? null,
      };
    })
  );

  return {
    templates: {
      ok: Boolean(templatesRes?.ok),
      error: templatesRes && !templatesRes.ok ? templatesRes.error : wabaId ? null : "WhatsApp Business Account id unknown",
      rows,
    },
    marketing: {
      ok: Boolean(templatesRes?.ok),
      error: templatesRes && !templatesRes.ok ? templatesRes.error : wabaId ? null : "WhatsApp Business Account id unknown",
      rows: marketingRows,
    },
  };
}

/** The setup page for a number connected through YCloud: same templates, YCloud's own steps 1 and 2. */
async function loadYCloudSetup(templateNames: Partial<Record<MessageKind, string>>): Promise<WhatsAppSetupStatus> {
  const env = whatsappEnv();
  const webhookUrl = ycloudWebhookUrl();
  const [numberRes, endpointRes] = await Promise.all([ycloudNumber(), ycloudEndpointStatus(webhookUrl)]);
  const number = numberRes.ok ? numberRes.data : null;
  const wabaId = number?.wabaId ?? null;
  const templatesRes = wabaId ? await listTemplates(wabaId, [...guestTemplateNames(templateNames), ...MARKETING_PACK_NAMES], env) : null;

  return {
    ycloud: {
      env: { number: Boolean(env.ycloud.from), webhookSecret: Boolean(env.ycloud.webhookSecret) },
      number: {
        error: numberRes.ok ? null : numberRes.error,
        display: number?.displayPhoneNumber ?? null,
        verifiedName: number?.verifiedName ?? null,
        qualityRating: number?.qualityRating ?? null,
        status: number?.status ?? null,
        messagingLimit: number?.messagingLimit ?? null,
        wabaId,
      },
      webhookUrl,
      webhookEvents: [...YCLOUD_WEBHOOK_EVENTS],
      endpoint: {
        error: endpointRes.ok ? null : endpointRes.error,
        found: endpointRes.ok && endpointRes.data.found,
        status: endpointRes.ok ? endpointRes.data.status : null,
        missingEvents: endpointRes.ok ? endpointRes.data.missingEvents : [],
      },
    },
    env: { accessToken: false, phoneNumberId: false, businessAccountId: false, appId: false, appSecret: false, verifyToken: false, forwardUrl: null, forwardSenders: [] },
    callbackUrl: webhookUrl,
    token: { ok: false, error: null, appId: null, type: null, expiresAt: null, isValid: false, scopes: [] },
    phone: {
      ok: numberRes.ok,
      error: numberRes.ok ? null : numberRes.error,
      id: number?.phoneNumber ?? null,
      displayPhoneNumber: number?.displayPhoneNumber ?? null,
      verifiedName: number?.verifiedName ?? null,
      qualityRating: number?.qualityRating ?? null,
      codeVerificationStatus: number?.status ?? null,
    },
    wabaId,
    wabaNotes: [],
    storedWabaId: "",
    storedAppId: "",
    webhook: { ok: false, error: null, apps: [], appCallbackUrl: null, appCallbackError: null, pointsHere: false, phone: null, phoneError: null },
    ...templateSections(templateNames, templatesRes, wabaId),
  };
}

/**
 * Everything the setup page shows, gathered with tolerance: each Meta call
 * that fails becomes an error string on its own section instead of failing
 * the page.
 */
export async function loadWhatsAppSetup(
  templateNames: Partial<Record<MessageKind, string>>,
  storedWabaId: string = "",
  storedAppId: string = ""
): Promise<WhatsAppSetupStatus> {
  if (whatsappEnv().provider === "ycloud") return loadYCloudSetup(templateNames);
  const env = withStoredAppId(withStoredBusinessAccountId(whatsappEnv(), storedWabaId), storedAppId);
  const callbackUrl = webhookCallbackUrl();

  const [tokenRes, phoneRes] = await Promise.all([debugToken(env), getPhoneNumber(env)]);
  const token: TokenInfo | null = tokenRes.ok ? tokenRes.data : null;
  const discovery = await discoverWabaId(env, token);
  const wabaId = discovery.wabaId;
  // Remember a discovered id so the template step and the webhook fallback
  // no longer depend on the token answering the same way next time.
  if (wabaId && !env.businessAccountId && !storedWabaId) {
    try {
      await updateSetting("messaging", { whatsapp_business_account_id: wabaId }, null);
      storedWabaId = wabaId;
    } catch (e) {
      logger.warn("whatsapp.setup", "could not store the discovered account id", { error: (e as Error).message });
    }
  }
  const appId = env.appId ?? token?.appId ?? null;

  const [phoneHookRes, appsRes, appSubRes, templatesRes] = await Promise.all([
    getPhoneWebhookConfig(env),
    wabaId ? getWabaSubscribedApps(wabaId, env) : Promise.resolve(null),
    appId && env.appSecret ? getAppSubscriptions(appId, env) : Promise.resolve(null),
    wabaId ? listTemplates(wabaId, [...guestTemplateNames(templateNames), ...MARKETING_PACK_NAMES], env) : Promise.resolve(null),
  ]);

  const apps = appsRes?.ok ? appsRes.data : [];
  const appCallback = appSubRes?.ok ? (appSubRes.data.find((s) => s.object === "whatsapp_business_account") ?? null) : null;
  const phoneHook = phoneHookRes.ok ? phoneHookRes.data : null;
  // Meta's precedence: phone override → account override → app callback.
  const effective = phoneHook
    ? (phoneHook.phoneNumber ?? phoneHook.whatsappBusinessAccount ?? phoneHook.application)
    : (apps.find((a) => a.overrideCallbackUri)?.overrideCallbackUri ?? appCallback?.callbackUrl ?? null);
  const pointsHere = effective === callbackUrl;

  return {
    ycloud: null,
    env: {
      accessToken: Boolean(env.accessToken),
      phoneNumberId: Boolean(env.phoneNumberId),
      businessAccountId: Boolean(env.businessAccountId),
      appId: Boolean(env.appId),
      appSecret: Boolean(env.appSecret),
      verifyToken: Boolean(env.verifyToken),
      forwardUrl: env.forwardUrl,
      forwardSenders: env.forwardSenders,
    },
    callbackUrl,
    token: {
      ok: tokenRes.ok,
      error: tokenRes.ok ? null : tokenRes.error,
      appId,
      type: token?.type ?? null,
      expiresAt: token?.expiresAt ?? null,
      isValid: token?.isValid ?? false,
      scopes: token?.scopes ?? [],
    },
    phone: {
      ok: phoneRes.ok,
      error: phoneRes.ok ? null : phoneRes.error,
      id: phoneRes.ok ? phoneRes.data.id : env.phoneNumberId,
      displayPhoneNumber: phoneRes.ok ? phoneRes.data.displayPhoneNumber : null,
      verifiedName: phoneRes.ok ? phoneRes.data.verifiedName : null,
      qualityRating: phoneRes.ok ? phoneRes.data.qualityRating : null,
      codeVerificationStatus: phoneRes.ok ? phoneRes.data.codeVerificationStatus : null,
    },
    wabaId,
    wabaNotes: discovery.notes,
    storedWabaId,
    storedAppId,
    webhook: {
      ok: Boolean(appsRes?.ok),
      error: appsRes && !appsRes.ok ? appsRes.error : wabaId ? null : "WhatsApp Business Account id unknown",
      apps: apps.map((a) => ({ id: a.id, name: a.name, overrideCallbackUri: a.overrideCallbackUri })),
      appCallbackUrl: appCallback?.callbackUrl ?? null,
      appCallbackError: appSubRes && !appSubRes.ok ? appSubRes.error : null,
      pointsHere,
      phone: phoneHook,
      phoneError: phoneHookRes.ok ? null : phoneHookRes.error,
    },
    ...templateSections(templateNames, templatesRes, wabaId),
  };
}
