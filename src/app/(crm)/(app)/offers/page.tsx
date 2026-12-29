import { createAdminClient } from "@/lib/supabase/admin";
import { FRONT_DESK_ROLES } from "@/lib/bk/staff";
import { getSettings } from "@/lib/bk/settings";
import { muscatToday } from "@/lib/booking-engine/dates";
import { guardPage, loadErrorMessage } from "@/components/admin/server";
import { NoAccess } from "@/components/admin/no-access";
import { LoadError } from "@/components/admin/load-error";
import { OffersView } from "@/components/admin/offers/offers-view";

export const dynamic = "force-dynamic";

/** Offers: a set price for a set number of nights, shown on the website until its last day. Same staff as the rates. */
export default async function OffersPage() {
  const session = await guardPage(FRONT_DESK_ROLES);
  if (!session) return <NoAccess title="Offers" />;
  try {
    const admin = createAdminClient();
    const [settings, types, plans] = await Promise.all([
      getSettings(),
      admin.from("bk_room_types").select("id, slug, name_en, name_ar, base_rate_omr").eq("is_active", true).order("sort_order"),
      admin.from("bk_rate_plans").select("*").eq("is_active", true),
    ]);
    if (types.error) throw new Error(types.error.message);
    if (plans.error) throw new Error(plans.error.message);
    return (
      <OffersView
        offers={settings.offers.list}
        rooms={(types.data ?? []).map((t) => ({ ...t, base_rate_omr: Number(t.base_rate_omr) }))}
        plans={(plans.data ?? []).map((p) => ({
          ...p,
          rate_omr: p.rate_omr === null ? null : Number(p.rate_omr),
          adjust_pct: p.adjust_pct === null ? null : Number(p.adjust_pct),
        }))}
        taxes={settings.taxes}
        today={muscatToday()}
      />
    );
  } catch (e) {
    return <LoadError title="Offers" message={loadErrorMessage(e)} />;
  }
}
