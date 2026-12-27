import { describe, expect, it } from "vitest";
import { consentState, offersAnswer, recordMarketingConsent, shouldRecordConsent } from "../marketing-consent";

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

describe("how an answer about offers reads", () => {
  const of = (consent: boolean | null, consent_source: string | null) => ({ consent, consent_source });

  it("says opted out only for a real no, not for a guest nobody asked", () => {
    expect(consentState(of(false, null))).toBe("notAsked");
    expect(consentState(of(null, null))).toBe("notAsked");
    expect(consentState(of(false, "checkin_kiosk"))).toBe("notAsked"); // an unticked box is no answer
    expect(consentState(of(false, "whatsapp_stop"))).toBe("optedOut");
    expect(consentState(of(false, "staff_toggle"))).toBe("optedOut");
    expect(consentState(of(true, "import"))).toBe("optedIn");
  });

  it("shows the desk's box ticked for a guest's own yes, never for the mark of the old import", () => {
    expect(offersAnswer(null)).toBe("none");
    expect(offersAnswer(of(false, null))).toBe("none");
    expect(offersAnswer(of(true, "import"))).toBe("none");
    expect(offersAnswer(of(true, "front_desk"))).toBe("desk");
    expect(offersAnswer(of(true, "website_booking"))).toBe("yes");
    expect(offersAnswer(of(false, "whatsapp_stop"))).toBe("no");
    expect(offersAnswer(of(false, "staff_toggle"))).toBe("no");
  });

  it("keeps the desk's yes when the guest ticks a form later", () => {
    expect(shouldRecordConsent(of(true, "front_desk"))).toBe(false);
  });
});
