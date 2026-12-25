import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@vercel/functions", () => ({ waitUntil: (p: Promise<unknown>) => void p }));
vi.mock("@/lib/booking-engine/tokens", () => ({ verifyBookingToken: () => true }));

type Room = { id: string; status: string; check_in: string; group_id?: string; group_no?: number };
const booking: Room & { group?: Room[] } = { id: "b1", status: "confirmed", check_in: "2099-01-10" };
const cancelBooking = vi.fn();
const cancelGroup = vi.fn();
vi.mock("@/lib/bk/bookings", () => ({ getBookingByRef: async () => booking, cancelBooking: (...a: unknown[]) => cancelBooking(...a), cancelGroup: (...a: unknown[]) => cancelGroup(...a) }));
vi.mock("@/lib/bk/settings", () => ({ getPublicSettings: async () => ({ times: { check_in: "14:00" }, cancellation: { hours_before: 48 } }) }));
const notifyCancellation = vi.fn();
vi.mock("@/lib/messaging/cancellation-notify", () => ({ notifyCancellation: (...a: unknown[]) => notifyCancellation(...a) }));

import { requestCancellationAction } from "../actions";

function form(room?: string): FormData {
  const f = new FormData();
  f.set("ref", "SAMA-26-TEST01");
  f.set("token", "0123456789abcdef");
  if (room !== undefined) f.set("room", room);
  return f;
}

beforeEach(() => {
  Object.assign(booking, { status: "confirmed", check_in: "2099-01-10", group: undefined, group_id: undefined, group_no: undefined });
  cancelGroup.mockReset().mockResolvedValue({ bookings: [], error: null });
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

describe("several rooms in one booking", () => {
  const rooms = (...statuses: string[]): Room[] => statuses.map((status, i) => ({ id: `r${i + 1}`, status, check_in: "2099-01-10", group_id: "r1", group_no: i + 1 }));
  function open(...statuses: string[]) {
    const group = rooms(...statuses);
    Object.assign(booking, { ...group[0], group });
  }

  it("cancels the one room the guest named and says the others stay", async () => {
    open("confirmed", "confirmed", "confirmed");
    expect(await requestCancellationAction(form("2"))).toEqual({ status: "cancelled", ref: "SAMA-26-TEST01", room: 2 });
    expect(cancelBooking.mock.calls[0][0]).toBe("r2");
    expect(cancelGroup).not.toHaveBeenCalled();
    expect(notifyCancellation).toHaveBeenCalledWith("r2");
  });

  it("cancels all of them in one step, with one notice", async () => {
    open("cancelled", "confirmed", "confirmed");
    expect(await requestCancellationAction(form(""))).toEqual({ status: "cancelled", ref: "SAMA-26-TEST01" });
    expect(cancelGroup).toHaveBeenCalledWith("r1", "guest");
    expect(cancelBooking).not.toHaveBeenCalled();
    expect(notifyCancellation).toHaveBeenCalledTimes(1);
    expect(notifyCancellation).toHaveBeenCalledWith("r2");
  });

  it("the last room closes the booking; a second tap or an unknown room changes nothing", async () => {
    open("cancelled", "confirmed");
    expect(await requestCancellationAction(form("2"))).toEqual({ status: "cancelled", ref: "SAMA-26-TEST01" });
    cancelBooking.mockClear();
    expect(await requestCancellationAction(form("1"))).toMatchObject({ status: "cancelled", room: 1 });
    expect(await requestCancellationAction(form("7"))).toEqual({ status: "error", error: "unknown" });
    expect(cancelBooking).not.toHaveBeenCalled();
  });
});
