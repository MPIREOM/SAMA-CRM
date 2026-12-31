// A photo in a guest's chat: its limits, its address, and how it is
// written in `messages.body` (the table has no media column). Client-safe.
//
// The file sits in the private bucket `chat-photos` (migration 0027). The
// record holds the address staff open it at, which needs a staff sign-in —
// never the expiring link WhatsApp was given.

export const CHAT_PHOTO_BUCKET = "chat-photos";
/** Below Vercel's 4.5 MB request limit and WhatsApp's 5 MB for a picture. */
export const CHAT_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
/** WhatsApp's own limit for a picture, so whatever a guest can send fits (the bucket's limit, migration 0033). */
export const CHAT_PHOTO_STORED_MAX_BYTES = 5 * 1024 * 1024;
/** WhatsApp's own limit for the text under a picture. */
export const CHAT_PHOTO_MAX_CAPTION = 1024;

const MARK = "[photo]";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const RECORD = new RegExp(`^\\[photo\\] (/api/messages/photo/${UUID}/${UUID})(?:\\n([\\s\\S]*))?$`, "i");

const UUID_ONLY = new RegExp(`^${UUID}$`, "i");
export const isUuid = (v: string): boolean => UUID_ONLY.test(v);

/** Where the file sits in the bucket. The name ends in .jpg for a PNG too: what it is comes from its bytes. */
export function chatPhotoPath(contactId: string, photoId: string): string {
  return `${contactId}/${photoId}.jpg`;
}

/** Where staff see it. */
export function chatPhotoUrl(contactId: string, photoId: string): string {
  return `/api/messages/photo/${contactId}/${photoId}`;
}

export function chatPhotoRecord(contactId: string, photoId: string, caption: string): string {
  const head = `${MARK} ${chatPhotoUrl(contactId, photoId)}`;
  return caption ? `${head}\n${caption}` : head;
}

export function parseChatPhotoRecord(body: string | null | undefined): { url: string; caption: string } | null {
  const m = body ? RECORD.exec(body) : null;
  return m ? { url: m[1], caption: m[2] ?? "" } : null;
}

/** The first bytes of every JPEG file. */
export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The two kinds of picture WhatsApp passes on, told by their first bytes. */
export function photoType(bytes: Uint8Array): "image/jpeg" | "image/png" | null {
  if (isJpeg(bytes)) return "image/jpeg";
  return bytes.length > PNG.length && PNG.every((b, i) => bytes[i] === b) ? "image/png" : null;
}
