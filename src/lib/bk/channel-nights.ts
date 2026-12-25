import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAll } from "@/lib/analytics/load";
import { muscatToday } from "@/lib/booking-engine/dates";
import { addDays, effectiveRate, type RatePlanLike } from "@/lib/booking-engine/pricing";
import {
  CHANNEL_HORIZON_NIGHTS,
  channelPrice,
  channelRooms,
  channelTasks,
  freeRoomsOnNight,
  type BookingChannel,
  type ChannelNight,
  type ChannelTask,
  type FreeRoomsInput,
} from "@/lib/booking-engine/channels";
import { getSettings } from "./settings";

// What each channel should show for the coming year, next to what the desk last
// typed there (bk_channel_nights, migration 0020).

type Admin = ReturnType<typeof createAdminClient>;
type BlockRow = FreeRoomsInput["blocks"][number];
type BookingRow = FreeRoomsInput["bookings"][number];

/** Rooms, blocks and bookings touching [from, to). */
export async function loadStock(admin: Admin, from: string, to: string): Promise<FreeRoomsInput> {
  const [rooms, blocks, bookings] = await Promise.all([
    admin.from("bk_rooms").select("id, room_type_id").eq("status", "active"),
    fetchAll<BlockRow>((a, z) =>
      admin.from("bk_inventory_blocks").select("id, room_id, room_type_id, start_date, end_date").lt("start_date", to).gt("end_date", from).order("id").range(a, z)
    ),
    fetchAll<BookingRow>((a, z) =>
      admin
        .from("bk_bookings")
        .select("id, room_type_id, check_in, check_out")
        .not("status", "in", "(cancelled,no_show)")
        .lt("check_in", to)
        .gt("check_out", from)
        .order("id")
        .range(a, z)
    ),
  ]);
  if (rooms.error) throw new Error(rooms.error.message);
  return { rooms: rooms.data ?? [], blocks, bookings };
}

/** The coming year as it should be on each channel, before what was typed is known. */
async function wantedNights(admin: Admin, channels: BookingChannel[]): Promise<Map<string, ChannelNight[]>> {
  const today = muscatToday();
  const to = addDays(today, CHANNEL_HORIZON_NIGHTS);
  const [types, plans, stock, settings] = await Promise.all([
    admin.from("bk_room_types").select("id, base_rate_omr, sort_order").eq("is_active", true).order("sort_order"),
    admin.from("bk_rate_plans").select("*").eq("is_active", true).gte("end_date", today),
    loadStock(admin, today, to),
    getSettings(),
  ]);
  if (types.error) throw new Error(types.error.message);
  if (plans.error) throw new Error(plans.error.message);
  const planLikes: RatePlanLike[] = (plans.data ?? []).map((p) => ({
    ...p,
    rate_omr: p.rate_omr === null ? null : Number(p.rate_omr),
    adjust_pct: p.adjust_pct === null ? null : Number(p.adjust_pct),
  }));
  const out = new Map<string, ChannelNight[]>(channels.map((c) => [c.id, []]));
  for (const t of types.data ?? []) {
    for (let d = today; d < to; d = addDays(d, 1)) {
      const rate = effectiveRate(Number(t.base_rate_omr), planLikes, t.id, d);
      const free = freeRoomsOnNight(stock, t.id, d);
      for (const c of channels) {
        out.get(c.id)?.push({ type_id: t.id, date: d, free, price: channelPrice(rate, c, settings.taxes), rooms: channelRooms(free, c, t.id), typed_price: null, typed_rooms: null });
      }
    }
  }
  return out;
}

export interface ChannelTodo {
  channel_id: string;
  name: string;
  /** Nothing was ever typed: the desk starts here. */
  fresh: boolean;
  tasks: ChannelTask[];
}

/**
 * What to change by hand, per channel. Channels that are off appear only while
 * something is still open on them. Null when the table is not there yet.
 */
export async function loadChannelTodos(channels: BookingChannel[]): Promise<ChannelTodo[] | null> {
  const admin = createAdminClient();
  const probe = await admin.from("bk_channel_nights").select("night").limit(1);
  if (probe.error) return null;
  if (channels.length === 0) return [];
  const [wanted, typed] = await Promise.all([
    wantedNights(admin, channels),
    fetchAll<{ channel_id: string; room_type_id: string; night: string; price_omr: number | null; rooms: number | null }>((a, z) =>
      admin
        .from("bk_channel_nights")
        .select("channel_id, room_type_id, night, price_omr, rooms")
        .gte("night", muscatToday())
        .order("channel_id")
        .order("room_type_id")
        .order("night")
        .range(a, z)
    ),
  ]);
  const byKey = new Map(typed.map((r) => [`${r.channel_id}|${r.room_type_id}|${r.night}`, r]));
  const started = new Set(typed.map((r) => r.channel_id));
  return channels
    .map((c) => {
      const nights = (wanted.get(c.id) ?? []).map((n) => {
        const r = byKey.get(`${c.id}|${n.type_id}|${n.date}`);
        return r ? { ...n, typed_price: r.price_omr === null ? null : Number(r.price_omr), typed_rooms: r.rooms } : n;
      });
      return { channel_id: c.id, name: c.name, fresh: c.active && !started.has(c.id), tasks: channelTasks(nights, c.active), active: c.active };
    })
    .filter((c) => c.active || c.tasks.length > 0)
    .map(({ active: _active, ...c }) => c);
}

const CHUNK = 500;

/** Remember what the channel shows now for some nights. */
export async function setTyped(channelId: string, kind: "price" | "rooms", typeId: string, nights: string[], value: number | null, actorId: string | null): Promise<void> {
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const rows = nights.map((night) => ({
    channel_id: channelId,
    room_type_id: typeId,
    night,
    ...(kind === "price" ? { price_omr: value } : { rooms: value }),
    updated_at: now,
    updated_by: actorId,
  }));
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await admin.from("bk_channel_nights").upsert(rows.slice(i, i + CHUNK), { onConflict: "channel_id,room_type_id,night" });
    if (error) throw new Error(error.message);
  }
}

/** Record the whole coming year as already typed. Returns the number of nights. */
export async function channelMatchesNow(channel: BookingChannel, actorId: string | null): Promise<number> {
  const admin = createAdminClient();
  const nights = (await wantedNights(admin, [channel])).get(channel.id) ?? [];
  const now = new Date().toISOString();
  const rows = nights.map((n) => ({ channel_id: channel.id, room_type_id: n.type_id, night: n.date, price_omr: n.price, rooms: n.rooms, updated_at: now, updated_by: actorId }));
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await admin.from("bk_channel_nights").upsert(rows.slice(i, i + CHUNK), { onConflict: "channel_id,room_type_id,night" });
    if (error) throw new Error(error.message);
  }
  // Nights gone by are of no use any more.
  await admin.from("bk_channel_nights").delete().lt("night", muscatToday());
  return rows.length;
}
