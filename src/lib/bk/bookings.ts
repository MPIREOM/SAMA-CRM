import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { BkAddon, BkBooking, BkBookingAddon, BkRoomType, BkRoom, BkScheduledMessage, BkMessageLog, Json } from "@/lib/database.types";
import type { ChannelMoney } from "@/lib/booking-engine/channels";
import { byRoomNo } from "@/lib/booking-engine/groups";
import type { AddonSelection } from "./types";

// Booking writes always go through the SECURITY DEFINER RPCs with the service
// role. Reads for the guest confirmation page also use the service role but
// are gated by the HMAC token (see booking-engine/tokens.ts).

export interface CreateBookingInput {
  room_type_id: string;
  check_in: string;
  check_out: string;
  adults: number;
  children: number;
  guest_name: string;
  guest_phone: string; // E.164
  guest_email?: string | null;
  nationality?: string | null;
  preferred_lang: "en" | "ar";
  special_requests?: string | null;
  internal_notes?: string | null;
  /** Bed layout for types that offer a choice (twin | king); the type's first option when omitted. */
  bed_preference?: string | null;
  promo_code?: string | null;
  source?: "website" | "staff" | "phone" | "walk_in" | "ota";
  status?: "pending" | "confirmed";
  room_id?: string | null;
  created_by?: string | null;
  /** Optional add-ons (APEX Zipline, transfers); priced server-side from bk_addons. */
  addons?: AddonSelection[] | null;
}

export type CreateBookingError =
  | "sold_out"
  | "min_stay"
  | "capacity_exceeded"
  | "invalid_dates"
  | "past_date"
  | "too_far_ahead"
  | "invalid_phone"
  | "guest_name_required"
  | "room_type_not_found"
  | "room_unavailable"
  | "room_invalid"
  | "addon_not_found"
  | "addon_quantity"
  | "channel_required"
  | "channel_total_required"
  | "rooms_required"
  | "too_many_rooms"
  | "unknown";

const KNOWN_ERRORS: CreateBookingError[] = [
  "sold_out",
  "min_stay",
  "capacity_exceeded",
  "invalid_dates",
  "past_date",
  "too_far_ahead",
  "invalid_phone",
  "guest_name_required",
  "room_type_not_found",
  "room_unavailable",
  "room_invalid",
  "addon_not_found",
  "addon_quantity",
  "channel_required",
  "channel_total_required",
  "rooms_required",
  "too_many_rooms",
];

export function mapBookingError(message: string): CreateBookingError {
  return KNOWN_ERRORS.find((k) => message.includes(k)) ?? "unknown";
}

export async function createBooking(
  input: CreateBookingInput
): Promise<{ booking: BkBooking; error: null } | { booking: null; error: CreateBookingError; detail: string }> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("bk_create_booking", { p: input as unknown as Json });
  if (error) return { booking: null, error: mapBookingError(error.message), detail: error.message };
  return { booking: data as unknown as BkBooking, error: null };
}

export type GroupRoomInput = Pick<CreateBookingInput, "room_type_id" | "adults" | "children" | "bed_preference" | "addons">;
export type CreateGroupBookingInput = Omit<CreateBookingInput, keyof GroupRoomInput | "room_id"> & { rooms: GroupRoomInput[] };

/** Two or more rooms for one guest: all of them are booked, or none (migration 0021). Rooms come back in order. */
export async function createGroupBooking(
  input: CreateGroupBookingInput
): Promise<{ bookings: BkBooking[]; error: null } | { bookings: null; error: CreateBookingError; detail: string }> {
  const { data, error } = await createAdminClient().rpc("bk_create_group_booking", { p: input as unknown as Json });
  if (error) return { bookings: null, error: mapBookingError(error.message), detail: error.message };
  return { bookings: (data as unknown as { bookings: BkBooking[] }).bookings, error: null };
}

/** Cancel every room of a group that is still to come, in one go. */
export async function cancelGroup(groupId: string, reason: string | null): Promise<{ bookings: BkBooking[]; error: null } | { bookings: null; error: string }> {
  const { data, error } = await createAdminClient().rpc("bk_cancel_group", { p_group_id: groupId, p_reason: reason ?? undefined });
  if (error) return { bookings: null, error: error.message };
  return { bookings: data as unknown as BkBooking[], error: null };
}

export interface CreateChannelBookingInput
  extends Pick<
    CreateBookingInput,
    | "room_type_id" | "check_in" | "check_out" | "adults" | "children" | "guest_name" | "guest_email" | "nationality"
    | "preferred_lang" | "special_requests" | "internal_notes" | "bed_preference" | "status" | "room_id" | "created_by"
  > {
  /** E.164, or empty when the channel hides it. */
  guest_phone: string;
  channel: string;
  channel_ref: string | null;
  /** The channel's id on the list, so its typed room count follows; null when it is no longer there. */
  channel_id: string | null;
  /** What the channel charged for the room, taxes included. */
  channel_total_omr: number;
  money: ChannelMoney;
}

/** Save a booking the channel has already sold: kept even when the hotel is full. Its guest messages are queued by the caller. */
export async function createChannelBooking(
  input: CreateChannelBookingInput
): Promise<{ booking: BkBooking & { overbooked: boolean }; error: null } | { booking: null; error: CreateBookingError; detail: string }> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("bk_create_channel_booking", { p: input as unknown as Json });
  if (error) return { booking: null, error: mapBookingError(error.message), detail: error.message };
  return { booking: data as unknown as BkBooking & { overbooked: boolean }, error: null };
}

/**
 * Channel name per booking id. A separate read, so the lists still load on a
 * database without migration 0020 (they then show no channel names).
 */
export async function channelNames(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await createAdminClient().from("bk_bookings").select("id, channel").in("id", ids).not("channel", "is", null);
  if (error) return new Map();
  return new Map((data ?? []).map((b) => [b.id, b.channel ?? ""]));
}

/** True once migration 0020 is in place. */
export async function channelBookingsReady(): Promise<boolean> {
  const { error } = await createAdminClient().from("bk_bookings").select("channel, channel_ref, channel_total_omr").limit(1);
  return !error;
}

export async function cancelBooking(
  bookingId: string,
  reason: string | null,
  actorUserId: string | null
): Promise<{ booking: BkBooking; error: null } | { booking: null; error: string }> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("bk_cancel_booking", {
    p_booking_id: bookingId,
    p_reason: reason ?? undefined,
    p_actor: actorUserId ?? undefined,
  });
  if (error) return { booking: null, error: error.message };
  return { booking: data as unknown as BkBooking, error: null };
}

export interface BookingAddonWithAddon extends BkBookingAddon {
  addon: BkAddon | null;
}

export interface BookingWithRelations extends BkBooking {
  room_type: BkRoomType | null;
  room: BkRoom | null;
  /** Present when loaded through getBookingByRef / getBookingById. */
  addons?: BookingAddonWithAddon[];
  /** Booked together with other rooms: all rooms of the group in order, this one and cancelled ones included. */
  group?: BookingWithRelations[];
}

const BOOKING_SELECT = "*, room_type:bk_room_types(*), room:bk_rooms(*), addons:bk_booking_addons(*, addon:bk_addons(*))";

/** Load the rooms booked together with this one. A booking of one room comes back as it is. */
async function withGroup(admin: ReturnType<typeof createAdminClient>, booking: BookingWithRelations | null): Promise<BookingWithRelations | null> {
  if (!booking?.group_id) return booking;
  const { data, error } = await admin.from("bk_bookings").select(BOOKING_SELECT).eq("group_id", booking.group_id);
  if (error) throw new Error(`group read failed: ${error.message}`);
  return { ...booking, group: byRoomNo((data ?? []) as unknown as BookingWithRelations[]) };
}

export async function getBookingByRef(ref: string): Promise<BookingWithRelations | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("bk_bookings")
    .select(BOOKING_SELECT)
    .eq("ref", ref.trim().toUpperCase())
    .maybeSingle();
  if (error) throw new Error(`booking read failed: ${error.message}`);
  return withGroup(admin, (data as unknown as BookingWithRelations) ?? null);
}

export async function getBookingById(id: string): Promise<BookingWithRelations | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("bk_bookings")
    .select(BOOKING_SELECT)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`booking read failed: ${error.message}`);
  return withGroup(admin, (data as unknown as BookingWithRelations) ?? null);
}

export async function getBookingMessages(bookingId: string): Promise<{
  scheduled: BkScheduledMessage[];
  log: BkMessageLog[];
}> {
  const admin = createAdminClient();
  const [s, l] = await Promise.all([
    admin.from("bk_scheduled_messages").select("*").eq("booking_id", bookingId).order("send_at"),
    admin.from("bk_message_log").select("*").eq("booking_id", bookingId).order("created_at", { ascending: false }),
  ]);
  return { scheduled: s.data ?? [], log: l.data ?? [] };
}
