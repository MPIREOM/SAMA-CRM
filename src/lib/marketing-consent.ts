import type { createAdminClient } from "@/lib/supabase/admin";

// Where a guest says yes to offers themselves: the box in the website booking
// and the one on the check-in form. Both start unticked, so a tick is the
// guest's own choice, and `contacts` keeps its source and time. A yes told to
// the front desk is ticked on /guest-upload (source "front_desk", migration 0028).

export type GuestConsentSource = "website_booking" | "checkin_kiosk";

export interface ExistingConsent {
  consent: boolean | null;
  consent_source: string | null;
}

/** Sources whose "no" is a real one: the guest typed a stop, or staff switched offers off. */
const REAL_NO = new Set(["whatsapp_stop", "staff_toggle"]);

/** How a contact's answer reads on the staff site: `false` alone also means that nobody has asked. */
export function consentState(c: ExistingConsent): "optedIn" | "optedOut" | "notAsked" {
  if (c.consent) return "optedIn";
  return REAL_NO.has(c.consent_source ?? "") ? "optedOut" : "notAsked";
}

/**
 * The same for the front desk's box: `desk` = ticked there, can be taken back;
 * `yes` = the guest said so elsewhere; `no` = opted out, not for the desk's box;
 * `none` = no answer of the guest's own (the mark of the old import is not one).
 */
export type OffersAnswer = "none" | "desk" | "yes" | "no";

export function offersAnswer(c: ExistingConsent | null | undefined): OffersAnswer {
  if (!c) return "none";
  if (c.consent) return c.consent_source === "import" ? "none" : c.consent_source === "front_desk" ? "desk" : "yes";
  return REAL_NO.has(c.consent_source ?? "") ? "no" : "none";
}

/**
 * Should a fresh tick be written over what the contact already has?
 *  - Never over a WhatsApp STOP: these forms are public, so only staff may
 *    reverse an opt-out, after speaking with the guest.
 *  - Yes over a consent that came with an imported list: the guest's own tick
 *    is the better record.
 *  - Otherwise only when there is no consent yet, so the first record stays.
 */
export function shouldRecordConsent(existing: ExistingConsent): boolean {
  if (existing.consent_source === "whatsapp_stop") return false;
  return existing.consent !== true || existing.consent_source === "import";
}

/** Record a guest's tick on their contact. An unticked box is never passed here: it is not an opt-out. */
export async function recordMarketingConsent(
  admin: ReturnType<typeof createAdminClient>,
  contactId: string,
  source: GuestConsentSource
): Promise<boolean> {
  const { data, error } = await admin.from("contacts").select("consent, consent_source").eq("id", contactId).maybeSingle();
  if (error) throw error;
  if (!data || !shouldRecordConsent(data)) return false;
  const { error: updErr } = await admin
    .from("contacts")
    .update({ consent: true, consent_source: source, consent_at: new Date().toISOString() })
    .eq("id", contactId);
  if (updErr) throw updErr;
  return true;
}

/** The guest asked on WhatsApp to stop: no marketing from now on, and no form tick reverses it. */
export async function stopOffers(admin: ReturnType<typeof createAdminClient>, contactId: string, at = new Date().toISOString()): Promise<void> {
  const { error } = await admin.from("contacts").update({ consent: false, consent_at: at, consent_source: "whatsapp_stop" }).eq("id", contactId);
  if (error) throw error;
}
