import { beforeEach, describe, expect, it, vi } from "vitest";
import { sampleBooking } from "../templates";

vi.mock("server-only", () => ({}));

const rpc = vi.fn();
const update = vi.fn();
const upsert = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: (...args: unknown[]) => rpc(...args),
    from: () => ({
      update: (patch: unknown) => ({ eq: async (_col: string, id: string) => update(patch, id) }),
      upsert: async (...args: unknown[]) => upsert(...args),
    }),
  }),
}));

import { scheduleChannelGuestMessages } from "../channel-guests";

const now = new Date("2026-12-26T08:00:00Z");
const booking = { ...sampleBooking("en"), id: "b1", contact_id: "c1", check_in: "2027-01-10", check_out: "2027-01-12" };

beforeEach(() => {
  rpc.mockReset().mockImplementation(async (name: string, args: { p_kind: string }) => ({ data: name === "bk_upsert_contact" ? "new-contact" : `at-${args.p_kind}`, error: null }));
  update.mockReset().mockReturnValue({ error: null });
  upsert.mockReset().mockResolvedValue({ error: null });
});

describe("scheduleChannelGuestMessages", () => {
  it("queues the WhatsApp messages without the confirmation, and never twice", async () => {
    expect(await scheduleChannelGuestMessages(booking, now)).toBe(4);
    const [rows, options] = upsert.mock.calls[0] as [{ kind: string; channel: string }[], unknown];
    expect(rows.map((r) => r.kind)).toEqual(["pre_arrival", "check_in_day", "post_stay", "return_offer"]);
    expect(rows.every((r) => r.channel === "whatsapp")).toBe(true);
    expect(options).toEqual({ onConflict: "booking_id,channel,kind", ignoreDuplicates: true });
    expect(update).not.toHaveBeenCalled();
  });

  it("records the guest as a contact when the number comes later", async () => {
    await scheduleChannelGuestMessages({ ...booking, contact_id: null }, now);
    expect(update).toHaveBeenCalledWith({ contact_id: "new-contact" }, "b1");
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it("does nothing without a number, for a cancelled booking or after the stay", async () => {
    expect(await scheduleChannelGuestMessages({ ...booking, guest_phone: "" }, now)).toBe(0);
    expect(await scheduleChannelGuestMessages({ ...booking, status: "cancelled" }, now)).toBe(0);
    expect(await scheduleChannelGuestMessages({ ...booking, check_in: "2026-12-20", check_out: "2026-12-22" }, now)).toBe(0);
    expect(upsert).not.toHaveBeenCalled();
  });
});
