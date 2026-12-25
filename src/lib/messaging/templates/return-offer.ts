// One month after check-out — WhatsApp `sama_return_offer_v2` (2 params), no email.
import type { BuiltMessage, Locale, TemplateContext } from "../types";
import { guestName } from "./shared";
import { cleanParam, previousVersion, renderWhatsAppBody, templateNameFor } from "./whatsapp-bodies";

/** {{1}} name · {{2}} hotel website. The code itself (SAMA10) is part of the approved text. */
export function returnOfferParams(ctx: TemplateContext): string[] {
  return [guestName(ctx), cleanParam(ctx.links.website)];
}

export function buildReturnOffer(ctx: TemplateContext, locale: Locale): BuiltMessage {
  const params = returnOfferParams(ctx);
  const templateName = templateNameFor("return_offer", ctx.settings.messaging.whatsapp_templates.return_offer);
  return {
    whatsapp: {
      templateName,
      langCode: locale,
      params,
      body: renderWhatsAppBody("return_offer", locale, params),
      previous: previousVersion("return_offer", templateName, locale, params),
    },
    email: null,
  };
}
