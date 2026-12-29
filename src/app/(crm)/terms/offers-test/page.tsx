import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSettings } from "@/lib/bk/settings";
import { OFFERS_PREVIEW } from "@/lib/bk/offers-sample";
import { muscatToday } from "@/lib/booking-engine/dates";
import { OffersView } from "@/components/admin/offers/offers-view";

export const dynamic = "force-dynamic";

// PREVIEW ONLY: the staff page without a sign-in, to look at. Nothing on it saves.
export default async function OffersTestPage() {
  if (!OFFERS_PREVIEW) notFound();
  const admin = createAdminClient();
  const [settings, types, plans] = await Promise.all([
    getSettings(),
    admin.from("bk_room_types").select("id, slug, name_en, name_ar, base_rate_omr").eq("is_active", true).order("sort_order"),
    admin.from("bk_rate_plans").select("*").eq("is_active", true),
  ]);
  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-8">
      <OffersView
        offers={settings.offers.list}
        rooms={(types.data ?? []).map((t) => ({ ...t, base_rate_omr: Number(t.base_rate_omr) }))}
        plans={(plans.data ?? []).map((p) => ({ ...p, rate_omr: p.rate_omr === null ? null : Number(p.rate_omr), adjust_pct: p.adjust_pct === null ? null : Number(p.adjust_pct) }))}
        taxes={settings.taxes}
        today={muscatToday()}
      />
    </main>
  );
}
