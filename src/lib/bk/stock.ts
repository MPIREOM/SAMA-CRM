import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";
import { fetchAll } from "@/lib/analytics/load";
import type { FreeRoomsInput } from "@/lib/booking-engine/channels";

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
