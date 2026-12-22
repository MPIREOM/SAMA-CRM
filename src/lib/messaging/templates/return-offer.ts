// One month after check-out — WhatsApp `sama_return_offer` (2 params), no email.
import type { BuiltMessage, Locale, TemplateContext } from "../types";
import { guestName } from "./shared";
import { cleanParam, DEFAULT_TEMPLATE_NAMES, renderWhatsAppBody } from "./whatsapp-bodies";

/** {{1}} name · {{2}} hotel website. The code itself (SAMA10) is part of the approved text. */
export function returnOfferParams(ctx: TemplateContext): string[] {
  return [guestName(ctx), cleanParam(ctx.links.website)];
}

export function buildReturnOffer(ctx: TemplateContext, locale: Locale): BuiltMessage {
  const params = returnOfferParams(ctx);
  return {
    whatsapp: {
      templateName: ctx.settings.messaging.whatsapp_templates.return_offer || DEFAULT_TEMPLATE_NAMES.return_offer,
      langCode: locale,
      params,
      body: renderWhatsAppBody("return_offer", locale, params),
    },
    email: null,
  };
}
