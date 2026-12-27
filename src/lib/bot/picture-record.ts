// How a picture the assistant sent is written in `messages.body`, and how it
// is read back. The table has no media column, so the caption and the link go
// in the text: staff see the picture in the inbox, and the assistant sees in
// the history which pictures a guest already has. Client-safe: the inbox uses it.

import { parseChatPhotoRecord } from "@/lib/inbox/chat-photo";

const MARK = "[picture]";

export function pictureRecord(caption: string, url: string): string {
  return `${MARK} ${caption.replace(/\s+/g, " ").trim()}\n${url}`;
}

export interface PictureRecord {
  caption: string;
  url: string;
  /** Anything stored after the link, such as the error of a failed send. */
  note: string;
}

export function parsePictureRecord(body: string | null | undefined): PictureRecord | null {
  // A photo staff sent from the inbox is written its own way; it reads the same.
  const photo = parseChatPhotoRecord(body);
  if (photo) return { ...photo, note: "" };
  if (!body?.startsWith(`${MARK} `)) return null;
  const [first, url = "", ...rest] = body.split("\n");
  if (!/^https?:\/\/\S+$/.test(url)) return null;
  return { caption: first.slice(MARK.length + 1), url, note: rest.join("\n").trim() };
}

/** The same record as the model sees it in the conversation: no link, so it cannot repeat one. */
export function pictureNote(caption: string): string {
  return caption ? `[picture sent: ${caption}]` : "[picture sent by the hotel team]";
}

/** Drop lines in which the model imitates such a note: only the tool sends pictures. */
export function stripPictureNotes(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/^\s*\[picture\b.*$/i.test(line))
    .join("\n")
    .trim();
}
