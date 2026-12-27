"use client";
// Example page for looks only: made-up guests, nothing is read from or written to the database. Never merge.
import { useMemo, useState } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { GuestUploadView, type GuestUploadActions } from "@/components/admin/guest-upload/guest-upload-view";
import type { SavedStay } from "@/lib/bk/guest-stays";
import type { UploadCheck } from "@/app/(crm)/(app)/guest-upload/actions";
import { addDays } from "@/lib/booking-engine/pricing";
import { websiteMatch } from "@/lib/guest-upload/plan";
import { mobileOf } from "@/lib/guest-upload/report";
import { consentState, type OffersAnswer } from "@/lib/marketing-consent";
import { COMMON } from "@/lib/i18n";
import { useLang } from "@/components/providers/lang-provider";
import { GuestPanel } from "@/components/inbox/guest-panel";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { Contact } from "@/lib/database.types";

const at11 = (d: string) => `${d}T07:00:00Z`;

/** Hands the page a made-up report, laid out like the hotel's: wrong headings, two days of check-outs. */
function loadExample(today: string) {
  const d = (n: number) => addDays(today, n);
  const lines = [
    ["Guest ID", "Guest Name", "Dept Date", "Firm Name", "Telephone 2", "Mobile 2", "Fax 2", "Email ID 2", "", "", "", "", "", ""],
    ["900001", "MR SALIM AL EXAMPLE", d(-1), "101", "OM", "", "", "", "", d(0), "", "96890000001", "", ""],
    ["900002", "MR SALIM AL EXAMPLE", d(-1), "102", "OM", "", "", "", "", d(0), "", "96890000001", "", ""],
    ["900003", "MS MARYAM AL EXAMPLE", d(-1), "105", "OM", "", "", "", "", d(0), "", "+96890000003", "", ""],
    ["900004", "MR JOHN SAMPLE", d(-2), "347", "GB", "", "", "", "", d(0), "", "+447700900001", "", ""],
    ["900005", "MR RAVI SAMPLE", d(-1), "231", "IN", "", "", "", "", d(0), "", "968900001", "", ""],
    ["900006", "MS ANNA BEISPIEL", d(-3), "348", "DE", "", "", "", "", d(-1), "", "+491700000001", "", ""],
    ["900007", "MR PAUL BEISPIEL", d(-3), "350", "DE", "", "", "", "", d(-1), "", "", "", ""],
    ["900008", "MR STILL HERE", d(-1), "351", "FR", "", "", "", "", d(2), "", "", "", ""],
    ["900009", "MR LONG GONE", d(-12), "352", "FR", "", "", "", "", d(-10), "", "", "", ""],
  ];
  const files = new DataTransfer();
  files.items.add(new File([lines.map((l) => l.join(",")).join("\n")], "made-up report.csv", { type: "text/csv" }));
  const input = document.querySelector<HTMLInputElement>('main input[type="file"]');
  if (!input) return;
  input.files = files.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

export function UploadDemo({ today }: { today: string }) {
  const make = (id: string, name: string, room: string, inn: string, out: string, phone: string | null, file: string | null, status = "pending", reason: string | null = null, offers: OffersAnswer = "none"): SavedStay => ({
    id, stay_key: id, guest_name: name, phone, phone_by_desk: false, file_phone: file, nationality: null, preferred_lang: "en", room_number: room, company: null,
    check_in: inn, check_out: out, contact_id: null, removed_at: null, created_by: null, created_at: "", updated_at: "",
    offers,
    thank_you: phone ? { status, send_at: at11(addDays(out, 1)), last_error: reason } : null,
  });
  const [stays, setStays] = useState<SavedStay[]>([
    make("s1", "Omar Example", "118", addDays(today, -1), today, "+96890000011", "+96890000011"),
    make("s2", "Clara Example", "240", addDays(today, -2), addDays(today, -1), "+4915100000012", "+4915100000012", "sent"),
    make("s4", "Huda Example", "242", addDays(today, -2), addDays(today, -1), "+96890000021", "+96890000021", "sent"),
    make("s5", "Huda Example", "243", addDays(today, -2), addDays(today, -1), "+96890000021", "+96890000021", "skipped", "sent_with_group"),
    make("s6", "Ivan Example", "244", addDays(today, -2), addDays(today, -1), "+971500000022", "+971500000022", "sent", null, "no"),
    make("s7", "Laila Example", "245", addDays(today, -3), addDays(today, -2), "+96890000023", "+96890000023", "sent", null, "yes"),
    make("s8", "Noor Example", "246", addDays(today, -3), addDays(today, -2), "+96890000024", "+96890000024", "sent", null, "desk"),
    make("s9", "Tom Example", "247", addDays(today, -3), addDays(today, -2), "+447700900025", "+447700900025", "sent"),
    make("s3", "Peter Example", "241", addDays(today, -2), today, null, "+96890000099"),
  ]);
  const website = useMemo(() => [{ ref: "SAMA-26-DEMO01", name: "Maryam Said Al Example", phone: "+96890000003", checkIn: addDays(today, -1), checkOut: today }, { ref: "SAMA-26-DEMO02", name: "Lukas Beispiel", phone: "+4915100000077", checkIn: addDays(today, -1), checkOut: today }], [today]);
  const actions: GuestUploadActions = {
    check: async (input) => {
      const { guests } = input as { guests: { key: string; name: string; phone: string | null; checkIn: string; checkOut: string }[] };
      const found: UploadCheck["website"] = {};
      const matched = new Set<string>();
      for (const g of guests) {
        const m = websiteMatch(g, website);
        const w = website.find((x) => x === m);
        if (!w) continue;
        found[g.key] = { ref: w.ref, name: w.name, by: w.phone === g.phone ? "phone" : "name" };
        matched.add(w.ref);
      }
      const saved = Object.fromEntries(stays.filter((s) => guests.some((g) => g.key === s.stay_key)).map((s) => [s.stay_key, s.phone]));
      return { ok: true, data: { today, saved, removed: [], website: found, websiteOnly: website.filter((w) => !matched.has(w.ref)).map(({ ref, name }) => ({ ref, name })), shared: [], offers: { "+447700900001": "no" } } };
    },
    save: async (input) => {
      const { guests } = input as { guests: { key: string; name: string; room: string | null; checkIn: string; checkOut: string; phone: string | null; filePhone: string | null; wantsOffers: boolean }[] };
      const known = new Set(stays.map((s) => s.stay_key));
      const next = guests.map((g) => make(g.key, g.name, g.room ?? "", g.checkIn, g.checkOut, g.phone, g.filePhone, "pending", null, g.wantsOffers ? "desk" : "none"));
      setStays((v) => [...next, ...v.filter((s) => !next.some((n) => n.id === s.id))]);
      return { ok: true, data: { added: guests.filter((g) => !known.has(g.key)).length, updated: guests.filter((g) => known.has(g.key)).length, offers: { changed: new Set(guests.filter((g) => g.wantsOffers).map((g) => g.phone)).size, refused: 0 } } };
    },
    update: async (input) => {
      const u = input as { id: string; phone: string; checkOut: string; lang: string };
      const phone = u.phone ? mobileOf(u.phone) : null;
      if (u.phone && !phone) return { ok: false, error: "invalid_phone" };
      setStays((v) => v.map((s) => (s.id === u.id ? { ...s, phone, check_out: u.checkOut, preferred_lang: u.lang, thank_you: phone ? { status: "pending", send_at: at11(addDays(u.checkOut, 1)), last_error: null } : null } : s)));
      return { ok: true };
    },
    offers: async (input) => {
      const { yes, takeBack } = input as { yes: string[]; takeBack: string[] };
      setStays((v) => v.map((s) => (s.phone && yes.includes(s.phone) ? { ...s, offers: "desk" } : s.phone && takeBack.includes(s.phone) ? { ...s, offers: "none" } : s)));
      return { ok: true, data: { changed: yes.length + takeBack.length, refused: 0 } };
    },
    remove: async (input) => {
      setStays((v) => v.filter((s) => s.id !== (input as { id: string }).id));
      return { ok: true };
    },
  };
  return (
    <AppShell role="reservation_desk" fullName="Example">
      <button type="button" className="mb-4 underline" onClick={() => loadExample(today)}>
        Load the made-up report
      </button>
      <GuestUploadView today={today} hotelRooms={[]} stays={stays} months={[today.slice(0, 7), "2026-11"]} month={null} schedule={{ post_stay_days_after: 1, post_stay_time: "11:00" }} actions={actions} />
      <Labels />
    </AppShell>
  );
}

const person = (name: string, phone: string, consent: boolean, consent_source: string | null): Contact => ({
  id: "00000000-0000-4000-8000-000000000000", name, phone, email: null, lang: "en", market: "Oman", tags: ["front_desk"], consent, consent_source, consent_at: null,
  last_stay: null, room_type: null, birthday: null, created_at: null, last_inbound_at: null, nationality: "OM", bot_paused_until: null, bot_handoff_reason: null,
});

/** The label as the inbox and the contacts list show it. */
function Labels() {
  const { lang } = useLang();
  const people = [person("Omar Example", "+96890000011", false, null), person("Ivan Example", "+971500000022", false, "whatsapp_stop"), person("Noor Example", "+96890000024", true, "front_desk")];
  return (
    <div className="pointer-events-none mt-6 flex items-start gap-6" id="labels">
      <GuestPanel contact={people[0]} onContactChange={() => {}} />
      <Card className="flex-1 overflow-hidden">
        <Table>
          <THead>
            <tr>
              <TH>{COMMON.name[lang]}</TH>
              <TH>{COMMON.phone[lang]}</TH>
              <TH>{COMMON.consent[lang]}</TH>
            </tr>
          </THead>
          <TBody>
            {people.map((c) => (
              <TR key={c.name}>
                <TD className="font-semibold">{c.name}</TD>
                <TD>
                  <bdi dir="ltr">{c.phone}</bdi>
                </TD>
                <TD>
                  <Badge variant={c.consent ? "green" : "gray"}>{COMMON[consentState(c)][lang]}</Badge>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
