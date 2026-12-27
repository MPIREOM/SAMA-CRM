import { createAdminClient } from "@/lib/supabase/admin";
import { FRONT_DESK_ROLES } from "@/lib/bk/staff";
import { getSettings } from "@/lib/bk/settings";
import { assistantConfigured, assistantDatabaseReady } from "@/lib/bot/respond";
import { guardPage, loadErrorMessage, param } from "@/components/admin/server";
import { NoAccess } from "@/components/admin/no-access";
import { LoadError } from "@/components/admin/load-error";
import { MessagingView, type PreviewMap, type QueueRow } from "@/components/admin/messaging/messaging-view";
import { MESSAGE_KINDS } from "@/components/admin/shared";
import { renderPreviewSafe, type PreviewChannel, type PreviewKind, type PreviewLocale } from "@/components/admin/messaging/preview-adapter";

export const dynamic = "force-dynamic";
// The "Try the assistant" box on this page calls the AI model from a server action.
export const maxDuration = 60;

const KINDS: PreviewKind[] = MESSAGE_KINDS;
const CHANNELS: PreviewChannel[] = ["email", "whatsapp"];
const LOCALES: PreviewLocale[] = ["en", "ar"];

export default async function MessagingPage({ searchParams }: { searchParams: { preview?: string | string[] } }) {
  const session = await guardPage(FRONT_DESK_ROLES);
  if (!session) return <NoAccess title="Messaging" />;

  try {
    const admin = createAdminClient();
    const [queue, log, settings] = await Promise.all([
      admin
        .from("bk_scheduled_messages")
        .select("*, booking:bk_bookings(ref, guest_name, guest_phone, guest_email, preferred_lang), stay:bk_guest_stays(guest_name, phone)")
        .order("send_at", { ascending: false })
        .limit(300),
      admin.from("bk_message_log").select("*").order("created_at", { ascending: false }).limit(200),
      getSettings(),
    ]);
    const dbReady = await assistantDatabaseReady();
    if (queue.error) throw new Error(queue.error.message);
    if (log.error) throw new Error(log.error.message);

    // Template previews (sample data) — server-rendered so the page needs no extra round-trips.
    const previews: PreviewMap = {};
    await Promise.all(
      KINDS.flatMap((kind) =>
        CHANNELS.flatMap((channel) =>
          LOCALES.map(async (locale) => {
            previews[`${kind}:${channel}:${locale}`] = await renderPreviewSafe(kind, channel, locale);
          })
        )
      )
    );

    const rows: QueueRow[] = (queue.data ?? []).map((m) => {
      const booking = Array.isArray(m.booking) ? (m.booking[0] ?? null) : m.booking;
      const stay = Array.isArray(m.stay) ? (m.stay[0] ?? null) : m.stay;
      return { ...m, booking, stay };
    });

    return (
      <MessagingView
        role={session.role}
        queue={rows}
        log={log.data ?? []}
        emailEnabled={settings.messaging.email_enabled}
        whatsappEnabled={settings.messaging.whatsapp_enabled}
        testPhone={settings.messaging.test_phone}
        testEmail={settings.messaging.test_email}
        staffAlert={{ enabled: settings.messaging.notify_new_booking, email: settings.messaging.notify_email }}
        assistant={{ ...settings.bot, keySet: assistantConfigured(), dbReady }}
        previews={previews}
        initialPreview={KINDS.find((k) => k === param(searchParams.preview))}
      />
    );
  } catch (e) {
    return <LoadError title="Messaging" message={loadErrorMessage(e)} />;
  }
}
