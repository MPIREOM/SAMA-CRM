import type { Metadata } from "next";
import { AppShell } from "@/components/layout/app-shell";
import { AutomationsView } from "@/components/automations/automations-view";
import { guestJourneys } from "@/lib/messaging/journeys";

// EXAMPLE ONLY, never merge: the page with today's live values typed in, no data read.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Automations (example)", robots: { index: false, follow: false } };

export default function Page({ searchParams }: { searchParams: { wa?: string } }) {
  return (
    <AppShell role="super_admin" fullName="Example">
      <AutomationsView
        journeys={guestJourneys({ email_enabled: true, whatsapp_enabled: searchParams.wa !== "off" }, { email: true, whatsapp: true })}
        schedule={{ pre_arrival_days_before: 3, pre_arrival_time: "10:00", check_in_day_time: "13:00", post_stay_days_after: 1, post_stay_time: "11:00", return_offer_time: "11:00" }}
      />
    </AppShell>
  );
}
