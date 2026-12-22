import { configuredAppUrl } from "@/lib/app-url";
import { whatsappEnv, whatsappSendConfigured } from "@/lib/whatsapp-env";
import { ADMIN_ROLES } from "@/lib/bk/staff";
import { getSettings } from "@/lib/bk/settings";
import { guardPage, loadErrorMessage } from "@/components/admin/server";
import { NoAccess } from "@/components/admin/no-access";
import { LoadError } from "@/components/admin/load-error";
import { SettingsView, type EnvStatus } from "@/components/admin/settings/settings-view";

export const dynamic = "force-dynamic";

function configured(name: string): boolean {
  const v = process.env[name];
  return Boolean(v) && !v!.includes("YOUR_");
}

export default async function SettingsPage() {
  const session = await guardPage(ADMIN_ROLES);
  if (!session) return <NoAccess title="Settings" />;

  const wa = whatsappEnv();
  // Presence only — secrets are never rendered.
  const env: EnvStatus = {
    whatsapp: whatsappSendConfigured(),
    whatsappWebhook:
      wa.provider === "ycloud" ? Boolean(wa.ycloud.webhookSecret && wa.ycloud.from) : Boolean(wa.verifyToken && wa.appSecret),
    resend: configured("RESEND_API_KEY"),
    emailFrom: configured("EMAIL_FROM"),
    serviceRole: configured("SUPABASE_SERVICE_ROLE_KEY"),
    cronSecret: configured("CRON_SECRET"),
    appUrl: configuredAppUrl() ?? "",
  };

  try {
    const settings = await getSettings();
    return (
      <SettingsView
        env={env}
        taxes={settings.taxes}
        times={settings.times}
        cancellation={settings.cancellation}
        contact={settings.contact}
        reviews={settings.reviews}
        booking={settings.booking}
        messaging={{
          pre_arrival_days_before: settings.messaging.pre_arrival_days_before,
          pre_arrival_time: settings.messaging.pre_arrival_time,
          post_stay_days_after: settings.messaging.post_stay_days_after,
          post_stay_time: settings.messaging.post_stay_time,
          check_in_day_time: settings.messaging.check_in_day_time,
          return_offer_time: settings.messaging.return_offer_time,
        }}
        promo={settings.promo}
        cronDispatchUrl={settings.cron.dispatch_url}
        cronSecretSet={Boolean(settings.cron.secret)}
      />
    );
  } catch (e) {
    return <LoadError title="Settings" message={loadErrorMessage(e)} />;
  }
}
