import { createAdminClient } from "@/lib/supabase/admin";
import { FRONT_DESK_ROLES } from "@/lib/bk/staff";
import { muscatToday } from "@/lib/booking-engine/dates";
import { getSettings } from "@/lib/bk/settings";
import { loadChannelTodos, loadStock } from "@/lib/bk/channel-nights";
import { freeRoomsOnNight } from "@/lib/booking-engine/channels";
import { addDays } from "@/lib/booking-engine/pricing";
import { guardPage, loadErrorMessage, param } from "@/components/admin/server";
import { NoAccess } from "@/components/admin/no-access";
import { LoadError } from "@/components/admin/load-error";
import { RatesView } from "@/components/admin/rates/rates-view";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

function monthBounds(month: string): { start: string; endExclusive: string } {
  const [y, m] = month.split("-").map((v) => parseInt(v, 10));
  const start = `${month}-01`;
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return { start, endExclusive: next };
}

export default async function RatesPage({ searchParams }: { searchParams: Search }) {
  const session = await guardPage(FRONT_DESK_ROLES);
  if (!session) return <NoAccess title="Rates" />;

  const monthParam = param(searchParams.month);
  const month = monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) ? monthParam : muscatToday().slice(0, 7);
  const { start, endExclusive } = monthBounds(month);

  try {
    const admin = createAdminClient();
    const [types, plans, blocks, stock, settings] = await Promise.all([
      admin.from("bk_room_types").select("id, name_en, name_ar, base_rate_omr, sort_order, is_active").order("sort_order"),
      admin.from("bk_rate_plans").select("*").order("priority", { ascending: false }).order("start_date"),
      admin
        .from("bk_inventory_blocks")
        .select("id, room_id, room_type_id, start_date, end_date, kind, reason, room:bk_rooms(room_type_id)")
        .lt("start_date", endExclusive)
        .gt("end_date", start),
      loadStock(admin, start, endExclusive),
      getSettings(),
    ]);
    if (types.error) throw new Error(types.error.message);
    if (plans.error) throw new Error(plans.error.message);
    if (blocks.error) throw new Error(blocks.error.message);
    const todos = await loadChannelTodos(settings.channels.list);

    // Free rooms per type and night, counted like bk_available_count.
    const free: Record<string, Record<string, number>> = {};
    for (const t of types.data ?? []) {
      free[t.id] = {};
      for (let d = start; d < endExclusive; d = addDays(d, 1)) free[t.id][d] = freeRoomsOnNight(stock, t.id, d);
    }

    return (
      <RatesView
        month={month}
        today={muscatToday()}
        free={free}
        channels={settings.channels.list}
        todos={todos}
        taxes={settings.taxes}
        types={(types.data ?? []).map((t) => ({ ...t, base_rate_omr: Number(t.base_rate_omr) }))}
        plans={(plans.data ?? []).map((p) => ({
          ...p,
          rate_omr: p.rate_omr === null ? null : Number(p.rate_omr),
          adjust_pct: p.adjust_pct === null ? null : Number(p.adjust_pct),
        }))}
        blocks={(blocks.data ?? []).map((b) => {
          const room = Array.isArray(b.room) ? b.room[0] : b.room;
          return {
            id: b.id,
            room_id: b.room_id,
            room_type_id: b.room_type_id ?? room?.room_type_id ?? null,
            start_date: b.start_date,
            end_date: b.end_date,
            kind: b.kind,
            reason: b.reason,
          };
        })}
      />
    );
  } catch (e) {
    return <LoadError title="Rates" message={loadErrorMessage(e)} />;
  }
}
