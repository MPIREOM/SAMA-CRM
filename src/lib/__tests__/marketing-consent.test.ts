import { describe, expect, it } from "vitest";
import { recordMarketingConsent, shouldRecordConsent } from "../marketing-consent";

type Row = { consent: boolean | null; consent_source: string | null };

/** Just enough of the Supabase client: one contact, and the updates written to it. */
function fakeAdmin(row: Row | null) {
  const updates: Record<string, unknown>[] = [];
  const admin = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
      update: (values: Record<string, unknown>) => ({
        eq: async () => {
          updates.push(values);
          return { error: null };
        },
      }),
    }),
  };
  return { admin: admin as unknown as Parameters<typeof recordMarketingConsent>[0], updates };
}

describe("shouldRecordConsent", () => {
  it("records a first consent", () => {
    expect(shouldRecordConsent({ consent: false, consent_source: null })).toBe(true);
    expect(shouldRecordConsent({ consent: null, consent_source: null })).toBe(true);
  });
  it("replaces a consent that came with an imported list", () => {
    expect(shouldRecordConsent({ consent: true, consent_source: "import" })).toBe(true);
  });
  it("keeps an earlier consent the guest gave", () => {
    expect(shouldRecordConsent({ consent: true, consent_source: "website_booking" })).toBe(false);
    expect(shouldRecordConsent({ consent: true, consent_source: "checkin_kiosk" })).toBe(false);
  });
  it("never reverses a WhatsApp STOP", () => {
    expect(shouldRecordConsent({ consent: false, consent_source: "whatsapp_stop" })).toBe(false);
  });
});

describe("recordMarketingConsent", () => {
  it("writes the source and the time", async () => {
    const { admin, updates } = fakeAdmin({ consent: false, consent_source: null });
    expect(await recordMarketingConsent(admin, "c1", "website_booking")).toBe(true);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ consent: true, consent_source: "website_booking" });
    expect(typeof updates[0].consent_at).toBe("string");
  });
  it("writes nothing after a STOP or without a contact", async () => {
    const stopped = fakeAdmin({ consent: false, consent_source: "whatsapp_stop" });
    expect(await recordMarketingConsent(stopped.admin, "c1", "website_booking")).toBe(false);
    expect(stopped.updates).toHaveLength(0);
    const missing = fakeAdmin(null);
    expect(await recordMarketingConsent(missing.admin, "c1", "website_booking")).toBe(false);
    expect(missing.updates).toHaveLength(0);
  });
});
