import { createAdminClient } from "@/lib/supabase/admin";
import { FRONT_DESK_ROLES } from "@/lib/bk/staff";
import { channelNames } from "@/lib/bk/bookings";
import { guardPage, isIsoDateParam, loadErrorMessage, param } from "@/components/admin/server";
import { NoAccess } from "@/components/admin/no-access";
import { LoadError } from "@/components/admin/load-error";
import { BOOKING_STATUSES, RESERVATIONS_PAGE_SIZE as PAGE_SIZE } from "@/components/admin/shared";
import {
  ReservationsView,
  type ReservationRow,
  type ReservationsFilters,
} from "@/components/admin/reservations/reservations-view";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

const ROW_SELECT =
  "id, ref, guest_name, guest_phone, guest_email, room_type_id, room_id, check_in, check_out, nights, adults, children, status, source, total_omr, created_at, group_id, group_no, room_type:bk_room_types(name_en, name_ar), room:bk_rooms(room_number), addons:bk_booking_addons(status, addon:bk_addons(kind, slug))";

/**
 * Booking ids with a live (non-cancelled) transfer add-on. PostgREST can't
 * filter a parent by an embedded child without `!inner`, and the emulator
 * doesn't support that either, so the "Has transfer" chip resolves ids first.
 */
async function bookingIdsWithTransfer(admin: ReturnType<typeof createAdminClient>): Promise<string[]> {
  const transfers = await admin.from("bk_addons").select("id").eq("kind", "transfer");
  if (transfers.error) throw new Error(transfers.error.message);
  const ids = (transfers.data ?? []).map((a) => a.id);
  if (ids.length === 0) return [];
  const lines = await admin.from("bk_booking_addons").select("booking_id").in("addon_id", ids).neq("status", "cancelled");
  if (lines.error) throw new Error(lines.error.message);
  return Array.from(new Set((lines.data ?? []).map((l) => l.booking_id)));
}

/** Escape a user string for PostgREST `or(...ilike...)` filters. */
function likeTerm(q: string): string {
  return `%${q.replace(/[%_,().\\"':]/g, " ").replace(/\s+/g, " ").trim()}%`;
}

export default async function ReservationsPage({ searchParams }: { searchParams: Search }) {
  const session = await guardPage(FRONT_DESK_ROLES);
  if (!session) return <NoAccess title="Reservations" />;

  const statusParam = param(searchParams.status) ?? "";
  const statuses = statusParam
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is (typeof BOOKING_STATUSES)[number] => (BOOKING_STATUSES as string[]).includes(s));
  const fromParam = param(searchParams.from);
  const toParam = param(searchParams.to);
  const filters: ReservationsFilters = {
    statuses,
    from: isIsoDateParam(fromParam) ? fromParam : "",
    to: isIsoDateParam(toParam) ? toParam : "",
    type: param(searchParams.type) ?? "",
    q: (param(searchParams.q) ?? "").slice(0, 80),
    transfer: param(searchParams.transfer) === "1",
    page: Math.max(1, parseInt(param(searchParams.page) ?? "1", 10) || 1),
  };

  try {
    const admin = createAdminClient();
    let query = admin.from("bk_bookings").select(ROW_SELECT, { count: "exact" });
    if (filters.statuses.length > 0) query = query.in("status", filters.statuses);
    if (filters.from) query = query.gte("check_in", filters.from);
    if (filters.to) query = query.lte("check_in", filters.to);
    if (filters.type) query = query.eq("room_type_id", filters.type);
    if (filters.q) {
      const term = likeTerm(filters.q);
      // The channel's own booking number, when the database has it (migration 0020).
      const byChannelRef = await admin.from("bk_bookings").select("id").ilike("channel_ref", term).limit(50);
      const ids = (byChannelRef.data ?? []).map((b) => b.id);
      // A guest with several rooms gives the first room's reference: find the others with it.
      const byGroupRef = await admin.from("bk_bookings").select("group_id").ilike("ref", term).not("group_id", "is", null).limit(50);
      const groups = Array.from(new Set((byGroupRef.data ?? []).map((b) => b.group_id)));
      query = query.or(
        `guest_name.ilike.${term},guest_phone.ilike.${term},ref.ilike.${term}${ids.length > 0 ? `,id.in.(${ids.join(",")})` : ""}${groups.length > 0 ? `,group_id.in.(${groups.join(",")})` : ""}`
      );
    }
    if (filters.transfer) {
      const ids = await bookingIdsWithTransfer(admin);
      // No transfers booked at all → an impossible id keeps the query shape and returns nothing.
      query = query.in("id", ids.length > 0 ? ids : ["00000000-0000-0000-0000-000000000000"]);
    }
    const offset = (filters.page - 1) * PAGE_SIZE;
    const [rows, types] = await Promise.all([
      query.order("check_in", { ascending: true }).order("created_at", { ascending: false }).range(offset, offset + PAGE_SIZE - 1),
      admin.from("bk_room_types").select("id, name_en, name_ar, sort_order").order("sort_order"),
    ]);
    if (rows.error) throw new Error(rows.error.message);
    if (types.error) throw new Error(types.error.message);

    const channels = await channelNames((rows.data ?? []).filter((r) => r.source === "ota").map((r) => r.id));
    const groupIds = Array.from(new Set((rows.data ?? []).flatMap((r) => (r.group_id ? [r.group_id] : []))));
    const groupSizes = new Map<string, number>();
    if (groupIds.length > 0) {
      const members = await admin.from("bk_bookings").select("group_id").in("group_id", groupIds);
      if (members.error) throw new Error(members.error.message);
      for (const m of members.data ?? []) if (m.group_id) groupSizes.set(m.group_id, (groupSizes.get(m.group_id) ?? 0) + 1);
    }
    const data: ReservationRow[] = (rows.data ?? []).map((r) => ({
      ...r,
      channel: channels.get(r.id) ?? null,
      group: r.group_id ? { no: Number(r.group_no ?? 1), of: groupSizes.get(r.group_id) ?? 1 } : null,
      total_omr: Number(r.total_omr),
      room_type: Array.isArray(r.room_type) ? (r.room_type[0] ?? null) : r.room_type,
      room: Array.isArray(r.room) ? (r.room[0] ?? null) : r.room,
      addons: (r.addons ?? []).map((l) => ({ status: l.status, addon: Array.isArray(l.addon) ? (l.addon[0] ?? null) : l.addon })),
    }));

    return (
      <ReservationsView
        rows={data}
        total={rows.count ?? 0}
        filters={filters}
        types={types.data ?? []}
        role={session.role}
      />
    );
  } catch (e) {
    return <LoadError title="Reservations" message={loadErrorMessage(e)} />;
  }
}
