import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";
import type { Message } from "@/lib/database.types";
import { getSettings } from "@/lib/bk/settings";

// What follows every reply staff send from the inbox, text or photo.

type Admin = ReturnType<typeof createAdminClient>;

/** Log the attempt, sent or failed (admin client — inserts bypass RLS). */
export async function logStaffReply(
  admin: Admin,
  contactId: string,
  body: string,
  result: { ok: boolean; messageId: string | null }
): Promise<Message | null> {
  const { data, error } = await admin
    .from("messages")
    .insert({
      contact_id: contactId,
      direction: "outbound",
      channel: "whatsapp",
      status: result.ok ? "sent" : "failed",
      body,
      provider_msg_id: result.messageId,
      sent_at: new Date().toISOString(),
    })
    .select("*")
    .single();
  if (error) console.error("Failed to log outbound message:", error);
  return data ?? null;
}

/**
 * A person has answered: the assistant stays quiet on this conversation for a
 * while (see src/lib/bot). Best effort — never fails the send.
 */
export async function pauseAssistantAfterReply(admin: Admin, contactId: string): Promise<void> {
  try {
    const { bot } = await getSettings();
    if (!bot.enabled) return;
    const until = new Date(Date.now() + Math.max(1, bot.pause_hours) * 3600_000).toISOString();
    await admin.from("contacts").update({ bot_paused_until: until }).eq("id", contactId);
  } catch (e) {
    console.error("Could not pause the assistant:", e);
  }
}
