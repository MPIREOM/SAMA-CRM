// Internal alert for the reservations desk when a guest cancels on the
// website: same plain layout as the new-booking alert (staff-new-booking.ts).
// Pure, like the other templates.
import { groupRef, moneyOf, sumMoney } from "@/lib/booking-engine/groups";
import { formatTotal } from "@/lib/booking-engine/pricing";
import type { TemplateContext } from "../types";
import { cancelledAndKept, cancelledInFreePeriod } from "./cancellation";
import { whatsappLink } from "./context";
import { renderEmail, type Block } from "./email-shell";
import { addonLines, addonNote, addonQuantityLabel, bedOf, guestName, longDate, nightsLabel, nightsOf, roomsLabel, typeName } from "./shared";
import { backOfficeBookingUrl, compactRange, guestsLine, muscatStamp, type StaffEmail } from "./staff-new-booking";

/** What the manage page stores when the guest leaves the reason empty. */
export const NO_REASON = "guest";

function goneName(ctx: TemplateContext): string {
  const { gone } = cancelledAndKept(ctx);
  return gone.length > 1 ? roomsLabel(gone.length, "en") : typeName(gone[0], "en");
}

export function staffCancellationSubject(ctx: TemplateContext): string {
  const b = ctx.booking;
  const { kept } = cancelledAndKept(ctx);
  return `Cancelled by the guest ${groupRef(b)} · ${goneName(ctx)}${kept.length > 0 ? ` (${roomsLabel(kept.length, "en")} still booked)` : ""} · ${compactRange(b.check_in, b.check_out)}`;
}

export function buildStaffCancellation(ctx: TemplateContext, backOfficeUrl: string = backOfficeBookingUrl(ctx.booking.id)): StaffEmail {
  const b = ctx.booking;
  const name = guestName(ctx);
  const cancelled = muscatStamp(b.cancelled_at);
  const booked = muscatStamp(b.created_at);
  const { gone, kept } = cancelledAndKept(ctx);
  const several = gone.length > 1;
  const partOfGroup = several || kept.length > 0;
  const bed = several ? null : bedOf(gone[0], "en");
  const email = (b.guest_email ?? "").trim();
  const reason = (b.cancel_reason ?? "").trim();
  const addons = addonLines(gone, (a) => a.status === "cancelled");
  const hours = ctx.settings.cancellation.hours_before;
  const guestTold = email && ctx.settings.messaging.email_enabled;

  const blocks: Block[] = [
    { type: "heading", text: kept.length > 0 ? `${roomsLabel(gone.length, "en")} of booking ${groupRef(b)} cancelled` : `Booking ${groupRef(b)} cancelled` },
    {
      type: "paragraph",
      text: `The guest cancelled ${several ? `${gone.length} rooms` : kept.length > 0 ? "one room" : "it"} on the website${cancelled ? ` on ${cancelled} (Muscat time)` : ""}${cancelledInFreePeriod(ctx) ? `, inside the free cancellation period (at least ${hours} hours before check-in)` : ""}. ${
        kept.length > 0
          ? `${roomsLabel(kept.length, "en")} of the same booking ${kept.length === 1 ? "is" : "are"} still booked: ${kept.map((r) => `${typeName(r, "en")} (${r.ref})`).join(", ")}. `
          : ""
      }${guestTold ? "A cancellation email goes to the guest separately; the send log shows whether it was delivered." : "The guest is not getting an email about it."}`,
    },
    {
      type: "callout",
      title: several ? "The rooms are open to book again" : "The room is open to book again",
      text: `${goneName(ctx)}${bed ? ` (${bed})` : ""} · ${compactRange(b.check_in, b.check_out)} · ${nightsLabel(nightsOf(ctx), "en")}`,
    },
    { type: "paragraph", text: `**Reason given:** ${reason && reason !== NO_REASON ? reason : "none."}` },
    { type: "paragraph", text: "**Guest**" },
    {
      type: "details",
      rows: [
        { label: "Name", value: name },
        { label: "Mobile", value: b.guest_phone, ltr: true },
        { label: "Email", value: email || "—", ltr: true },
        { label: "Messages in", value: b.preferred_lang === "ar" ? "Arabic" : "English" },
      ],
    },
    { type: "paragraph", text: "**Cancelled stay**" },
    {
      type: "details",
      rows: [
        { label: "Booking ref", value: groupRef(b), ltr: true },
        ...(partOfGroup
          ? gone.map((r) => ({
              label: `Room ${Number(r.group_no ?? 1)}`,
              value: [typeName(r, "en"), bedOf(r, "en"), guestsLine(r.adults, r.children), r.room?.room_number ? `Room ${r.room.room_number}` : "none was assigned", r.ref]
                .filter(Boolean)
                .join(" · "),
            }))
          : [
              { label: "Room type", value: typeName(b, "en") },
              ...(bed ? [{ label: "Beds", value: bed }] : []),
              { label: "Room", value: b.room?.room_number ? `Room ${b.room.room_number}` : "None was assigned" },
            ]),
        { label: "Check-in", value: longDate(b.check_in, "en") },
        { label: "Check-out", value: longDate(b.check_out, "en") },
        { label: "Nights", value: String(nightsOf(ctx)) },
        ...(partOfGroup ? [] : [{ label: "Guests", value: guestsLine(b.adults, b.children) }]),
        { label: partOfGroup ? "Total of the cancelled rooms" : "Booking total", value: `OMR ${formatTotal(sumMoney(gone.map(moneyOf)).total)}` },
        ...(kept.length > 0 ? [{ label: "New booking total", value: `OMR ${formatTotal(sumMoney(kept.map(moneyOf)).total)}` }] : []),
        ...(booked ? [{ label: "Booked on", value: booked }] : []),
      ],
    },
  ];

  if (addons.length > 0) {
    blocks.push({ type: "paragraph", text: "**Add-ons cancelled with it**" });
    blocks.push({
      type: "details",
      rows: addons.map((a) => ({ label: addonQuantityLabel(a, "en"), value: addonNote(a, "en") || "No longer needed" })),
    });
  }

  blocks.push({
    type: "buttons",
    buttons: [
      { label: "Open in the back-office", url: backOfficeUrl },
      { label: "WhatsApp the guest", url: whatsappLink(b.guest_phone), secondary: true },
    ],
  });
  blocks.push({ type: "divider" });
  blocks.push({
    type: "small",
    text: "Sent automatically when a guest cancels on the website, to the same addresses as the new-booking alert. Change them or switch both off under Messaging → New-booking alert.",
  });

  const subject = staffCancellationSubject(ctx);
  const rendered = renderEmail({
    locale: "en",
    title: subject,
    preheader: `${name} · ${b.guest_phone} · ${goneName(ctx)} · ${compactRange(b.check_in, b.check_out)}`,
    blocks,
    footer: [`${ctx.settings.hotel.name_en} · ${ctx.settings.hotel.name_ar}`, "Internal notification — not sent to the guest."],
  });
  return { subject, html: rendered.html, text: rendered.text };
}
