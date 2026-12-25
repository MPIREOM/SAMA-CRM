"use server";

import { revalidatePath } from "next/cache";
import { waitUntil } from "@vercel/functions";
import { z } from "zod";
import { cancelBooking, cancelGroup, getBookingByRef } from "@/lib/bk/bookings";
import { getPublicSettings } from "@/lib/bk/settings";
import { isLiveRoom, roomsOf } from "@/lib/booking-engine/groups";
import { verifyBookingToken } from "@/lib/booking-engine/tokens";
import { logger } from "@/lib/logger";
import { notifyCancellation } from "@/lib/messaging/cancellation-notify";
import { canCancelOnline } from "@/components/guest/lib";

// Guest-initiated cancellation. The token gates access; the deadline is
// re-checked server-side against the live settings. In a booking of several
// rooms the guest names one room, or cancels all that are still booked.

const inputSchema = z.object({
  ref: z.string().regex(/^[A-Z0-9-]{6,24}$/i),
  token: z.string().min(8).max(128),
  reason: z.string().trim().max(300).default(""),
  /** Room number within the booking; empty = the whole booking. */
  room: z.union([z.literal("").transform(() => null), z.coerce.number().int().min(1).max(99)]).default(""),
});

export type CancelState = { status: "idle" } | { status: "cancelled"; ref: string; /** Only this room; the others stay booked. */ room?: number } | { status: "error"; error: "deadline" | "unknown" };

export async function requestCancellationAction(prev: CancelState | FormData, maybeFormData?: FormData): Promise<CancelState> {
  // With JS: (prevState, formData). Progressive enhancement (no JS): (formData).
  const formData = maybeFormData ?? (prev instanceof FormData ? prev : new FormData());
  const parsed = inputSchema.safeParse({
    ref: formData.get("ref"),
    token: formData.get("token"),
    reason: formData.get("reason") ?? "",
    room: formData.get("room") ?? "",
  });
  if (!parsed.success) return { status: "error", error: "unknown" };
  const ref = parsed.data.ref.toUpperCase();
  if (!verifyBookingToken(ref, parsed.data.token)) return { status: "error", error: "unknown" };

  try {
    const [booking, settings] = await Promise.all([getBookingByRef(ref), getPublicSettings()]);
    if (!booking) return { status: "error", error: "unknown" };
    const rooms = roomsOf(booking);
    const no = parsed.data.room;
    // An old tab of a booking of several rooms must not guess which one is meant.
    if (no !== null && !rooms.some((b) => Number(b.group_no ?? 1) === no)) return { status: "error", error: "unknown" };
    const wanted = no === null ? rooms : rooms.filter((b) => Number(b.group_no ?? 1) === no);
    const open = wanted.filter(isLiveRoom);
    const stays = no !== null && rooms.some((b) => isLiveRoom(b) && !wanted.includes(b));
    const done: CancelState = stays && no !== null ? { status: "cancelled", ref, room: no } : { status: "cancelled", ref };
    if (open.length === 0) return wanted.some((b) => b.status === "cancelled") ? done : { status: "error", error: "deadline" };
    if (!open.every((b) => canCancelOnline(b, settings))) return { status: "error", error: "deadline" };

    const reason = parsed.data.reason || "guest";
    const all = no === null && booking.group_id;
    const res = all ? await cancelGroup(all, reason) : await cancelBooking(open[0].id, reason, null);
    if (res.error) {
      logger.warn("guest.manage", "cancel rejected", { ref, error: res.error });
      return { status: "error", error: "unknown" };
    }
    // The database accepts one cancellation per booking, so this runs once.
    // The emails go out after the page has answered: they can neither delay
    // nor fail the cancellation (notifyCancellation never throws). Rooms
    // cancelled together go into one email.
    waitUntil(notifyCancellation(open[0].id));
    revalidatePath(`/en/booking/${ref}`);
    revalidatePath(`/ar/booking/${ref}`);
    revalidatePath(`/en/booking/${ref}/manage`);
    revalidatePath(`/ar/booking/${ref}/manage`);
    return done;
  } catch (err) {
    logger.error("guest.manage", "cancel crashed", { ref, error: err instanceof Error ? err.message : String(err) });
    return { status: "error", error: "unknown" };
  }
}
