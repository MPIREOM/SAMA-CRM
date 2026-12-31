import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { ycloudEnv } from "@/lib/whatsapp-env";
import { CHAT_PHOTO_BUCKET, CHAT_PHOTO_STORED_MAX_BYTES, chatPhotoPath, chatPhotoRecord, photoType } from "./chat-photo";
import { parsePhotoPlaceholder } from "./guest-photo";

// Copies a photo out of WhatsApp into the hotel's own private bucket. YCloud's
// link stops working after 7 days and needs the account's key, so the inbox
// cannot show it directly.

type Admin = ReturnType<typeof createAdminClient>;

const TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 3;
const RETRY_WAITS_MS = [2_000, 6_000];

class NoUseRetrying extends Error {}

/** Only YCloud itself gets the key, never a file host it forwards to. */
function isYCloudHost(host: string): boolean {
  return host === "ycloud.com" || host.endsWith(".ycloud.com");
}

async function download(link: string): Promise<Uint8Array> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = new URL(link);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (url.protocol !== "https:") throw new NoUseRetrying("not_https");
    const { apiKey } = ycloudEnv();
    // Redirects are followed by hand: fetch would pass the key on to the next host.
    const res = await fetch(url, {
      headers: apiKey && isYCloudHost(url.hostname) ? { "X-API-Key": apiKey } : {},
      redirect: "manual",
      cache: "no-store",
      signal,
    });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (next) {
      url = new URL(next, url);
      continue;
    }
    if (!res.ok) {
      const passing = res.status >= 500 || res.status === 408 || res.status === 429;
      throw passing ? new Error(`http_${res.status}`) : new NoUseRetrying(`http_${res.status}`);
    }
    if (Number(res.headers.get("content-length") ?? 0) > CHAT_PHOTO_STORED_MAX_BYTES) throw new NoUseRetrying("too_large");
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > CHAT_PHOTO_STORED_MAX_BYTES) throw new NoUseRetrying("too_large");
    return bytes;
  }
  throw new NoUseRetrying("too_many_redirects");
}

/**
 * Fetch the photo of a message already stored as "[image]" and show it there.
 * Never throws: without the file the message keeps saying that a photo came.
 * Safe to run twice for the same message.
 */
export async function savePhoto(admin: Admin, providerMsgId: string, link: string, waits: number[] = RETRY_WAITS_MS): Promise<"saved" | "skipped" | "failed"> {
  try {
    const { data: row, error } = await admin.from("messages").select("id, contact_id, body").eq("provider_msg_id", providerMsgId).limit(1).maybeSingle();
    if (error) throw error;
    const caption = parsePhotoPlaceholder(row?.body);
    if (!row?.contact_id || caption === null) return "skipped";

    for (let attempt = 0; ; attempt++) {
      try {
        const bytes = await download(link);
        // What the sender calls the file proves nothing, so look at the bytes.
        const contentType = photoType(bytes);
        if (!contentType) throw new NoUseRetrying("not_a_photo");
        const { error: upErr } = await admin.storage
          .from(CHAT_PHOTO_BUCKET)
          .upload(chatPhotoPath(row.contact_id, row.id), bytes, { contentType, upsert: true });
        if (upErr) throw upErr;
        const { error: saveErr } = await admin.from("messages").update({ body: chatPhotoRecord(row.contact_id, row.id, caption) }).eq("id", row.id);
        if (saveErr) throw saveErr;
        return "saved";
      } catch (e) {
        if (e instanceof NoUseRetrying || attempt >= waits.length) throw e;
        await new Promise((r) => setTimeout(r, waits[attempt]));
      }
    }
  } catch (e) {
    logger.warn("inbox.photo", "photo from WhatsApp not saved", { error: (e as Error).message });
    return "failed";
  }
}
