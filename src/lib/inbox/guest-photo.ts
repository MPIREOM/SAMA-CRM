import type { Message } from "@/lib/database.types";
import { parseChatPhotoRecord } from "./chat-photo";

// A photo that reached the inbox through WhatsApp: from a guest, or sent by
// staff in YCloud's own app. Its row is stored at once as "[image]" plus the
// caption; as soon as the file is in the private bucket (save-photo.ts) the
// text becomes the same record as a photo staff sent from the inbox.
// Client-safe.

const PLACEHOLDER = "[image]";

export function photoPlaceholder(caption: string | null | undefined): string {
  const text = caption?.trim();
  return text ? `${PLACEHOLDER}\n${text}` : PLACEHOLDER;
}

/** The caption of a photo whose file is not here yet, "" without one; null for any other text. */
export function parsePhotoPlaceholder(body: string | null | undefined): string | null {
  if (body === PLACEHOLDER) return "";
  return body?.startsWith(`${PLACEHOLDER}\n`) ? body.slice(PLACEHOLDER.length + 1) : null;
}

/**
 * The photo in a message, whoever sent it; `url` is null while (or because)
 * the file is not here. A record counts only with the address of this very
 * message's guest, so a guest who types one gets no picture out of it.
 */
export function photoOfMessage(m: Pick<Message, "body" | "contact_id">): { url: string | null; caption: string } | null {
  const saved = parseChatPhotoRecord(m.body);
  if (saved) return saved.url.split("/")[4] === m.contact_id ? saved : null;
  const caption = parsePhotoPlaceholder(m.body);
  return caption === null ? null : { url: null, caption };
}

/** The same message as the assistant reads it: that a photo came, and its caption, never an address. */
export function photoTextForAssistant(body: string): string {
  const saved = parseChatPhotoRecord(body);
  return saved ? photoPlaceholder(saved.caption) : body;
}
