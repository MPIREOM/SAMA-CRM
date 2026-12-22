import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@vercel/functions", () => ({ waitUntil: (p: Promise<unknown>) => void p }));
vi.mock("@/lib/booking-engine/tokens", () => ({ verifyBookingToken: () => true }));

const booking = { id: "b1", status: "confirmed", check_in: "2099-01-10" };
const cancelBooking = vi.fn();
vi.mock("@/lib/bk/bookings", () => ({ getBookingByRef: async () => booking, cancelBooking: (...a: unknown[]) => cancelBooking(...a) }));
vi.mock("@/lib/bk/settings", () => ({ getPublicSettings: async () => ({ times: { check_in: "14:00" }, cancellation: { hours_before: 48 } }) }));
const notifyCancellation = vi.fn();
vi.mock("@/lib/messaging/cancellation-notify", () => ({ notifyCancellation: (...a: unknown[]) => notifyCancellation(...a) }));

import { requestCancellationAction } from "../actions";

function form(): FormData {
  const f = new FormData();
  f.set("ref", "SAMA-26-TEST01");
  f.set("token", "0123456789abcdef");
  return f;
}

beforeEach(() => {
  Object.assign(booking, { status: "confirmed", check_in: "2099-01-10" });
  cancelBooking.mockReset().mockResolvedValue({ booking, error: null });
  notifyCancellation.mockReset().mockResolvedValue({ guest: "sent", desk: "sent" });
});

describe("guest cancellation: who gets told, and when", () => {
  it("sends the emails once the cancellation is accepted, without waiting for them", async () => {
    notifyCancellation.mockReturnValue(new Promise(() => {})); // a mail provider that never answers
    expect(await requestCancellationAction(form())).toEqual({ status: "cancelled", ref: "SAMA-26-TEST01" });
    expect(notifyCancellation).toHaveBeenCalledTimes(1);
    expect(notifyCancellation).toHaveBeenCalledWith("b1");
  });

  it("sends nothing when the booking was already cancelled, is past the deadline, or the database refuses", async () => {
    booking.status = "cancelled";
    expect((await requestCancellationAction(form())).status).toBe("cancelled");
    Object.assign(booking, { status: "confirmed", check_in: "2020-01-10" });
    expect(await requestCancellationAction(form())).toEqual({ status: "error", error: "deadline" });
    booking.check_in = "2099-01-10";
    cancelBooking.mockResolvedValue({ booking: null, error: "not_cancellable" }); // the second of two taps
    expect(await requestCancellationAction(form())).toEqual({ status: "error", error: "unknown" });
    expect(notifyCancellation).not.toHaveBeenCalled();
  });
});
