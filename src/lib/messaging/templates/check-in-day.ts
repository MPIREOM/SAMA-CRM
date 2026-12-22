// Check-in day guide — WhatsApp `sama_check_in_day` (1 param), no email.
// The three links are part of the approved text (ACTIVITY_LINKS), so changing
// one means submitting the template to Meta again.
import type { BuiltMessage, Locale, TemplateContext } from "../types";
import { guestName } from "./shared";
import { DEFAULT_TEMPLATE_NAMES, renderWhatsAppBody } from "./whatsapp-bodies";

/** {{1}} name. */
export function checkInDayParams(ctx: TemplateContext): string[] {
  return [guestName(ctx)];
}

export function buildCheckInDay(ctx: TemplateContext, locale: Locale): BuiltMessage {
  const params = checkInDayParams(ctx);
  return {
    whatsapp: {
      templateName: ctx.settings.messaging.whatsapp_templates.check_in_day || DEFAULT_TEMPLATE_NAMES.check_in_day,
      langCode: locale,
      params,
      body: renderWhatsAppBody("check_in_day", locale, params),
    },
    email: null,
  };
}
