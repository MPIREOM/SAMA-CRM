import "server-only";

import { whatsappSendConfigured } from "@/lib/whatsapp-env";
import type { Connected } from "./journeys";
import { emailConfigured } from "./providers/email";

/** Which channels have what they need to send: the same checks the providers make before a send. */
export function connectedChannels(): Connected {
  return { email: emailConfigured(), whatsapp: whatsappSendConfigured() };
}
