import { ADMIN_ROLES } from "@/lib/bk/staff";
import { getSettings } from "@/lib/bk/settings";
import { connectedChannels } from "@/lib/messaging/connected";
import { guestJourneys } from "@/lib/messaging/journeys";
import { guardPage, loadErrorMessage } from "@/components/admin/server";
import { NoAccess } from "@/components/admin/no-access";
import { LoadError } from "@/components/admin/load-error";
import { AutomationsView } from "@/components/automations/automations-view";

export const dynamic = "force-dynamic";

// The guest messages that really go out. The five rows of the old `automations`
// table are not shown: their runner is off and must not be switched on again.
export default async function AutomationsPage() {
  const session = await guardPage(ADMIN_ROLES);
  if (!session) return <NoAccess title="Automations" />;

  try {
    const { messaging: m } = await getSettings();
    return (
      <AutomationsView
        journeys={guestJourneys(m, connectedChannels())}
        schedule={{
          pre_arrival_days_before: m.pre_arrival_days_before,
          pre_arrival_time: m.pre_arrival_time,
          check_in_day_time: m.check_in_day_time,
          post_stay_days_after: m.post_stay_days_after,
          post_stay_time: m.post_stay_time,
          return_offer_time: m.return_offer_time,
        }}
      />
    );
  } catch (e) {
    return <LoadError title="Automations" message={loadErrorMessage(e)} />;
  }
}
