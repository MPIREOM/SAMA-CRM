// Internal alert for the reservations desk when a guest cancels on the
// website: same plain layout as the new-booking alert (staff-new-booking.ts).
// Pure, like the other templates.
import { formatTotal } from "@/lib/booking-engine/pricing";
import type { TemplateContext } from "../types";
import { cancelledInFreePeriod } from "./cancellation";
import { whatsappLink } from "./context";
import { renderEmail, type Block } from "./email-shell";
import { addonQuantityLabel, bedChoice, guestName, longDate, nightsLabel, nightsOf, roomName } from "./shared";
import { backOfficeBookingUrl, compactRange, guestsLine, muscatStamp, type StaffEmail } from "./staff-new-booking";

/** What the manage page stores when the guest leaves the reason empty. */
export const NO_REASON = "guest";

export function staffCancellationSubject(ctx: TemplateContext): string {
  const b = ctx.booking;
  return `Cancelled by the guest ${b.ref} · ${roomName(ctx, "en")} · ${compactRange(b.check_in, b.check_out)}`;
}

export function buildStaffCancellation(ctx: TemplateContext, backOfficeUrl: string = backOfficeBookingUrl(ctx.booking.id)): StaffEmail {
  const b = ctx.booking;
  const name = guestName(ctx);
  const cancelled = muscatStamp(b.cancelled_at);
  const booked = muscatStamp(b.created_at);
  const bed = bedChoice(ctx, "en");
  const email = (b.guest_email ?? "").trim();
  const reason = (b.cancel_reason ?? "").trim();
  const addons = (b.addons ?? []).filter((a) => a.status === "cancelled");
  const hours = ctx.settings.cancellation.hours_before;
  const guestTold = email && ctx.settings.messaging.email_enabled;

  const blocks: Block[] = [
    { type: "heading", text: `Booking ${b.ref} cancelled` },
    {
      type: "paragraph",
      text: `The guest cancelled it on the website${cancelled ? ` on ${cancelled} (Muscat time)` : ""}${cancelledInFreePeriod(ctx) ? `, inside the free cancellation period (at least ${hours} hours before check-in)` : ""}. ${
        guestTold ? "A cancellation email goes to the guest separately; the send log shows whether it was delivered." : "The guest is not getting an email about it."
      }`,
    },
    {
      type: "callout",
      title: "The room is open to book again",
      text: `${roomName(ctx, "en")}${bed ? ` (${bed})` : ""} · ${compactRange(b.check_in, b.check_out)} · ${nightsLabel(nightsOf(ctx), "en")}`,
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
        { label: "Booking ref", value: b.ref, ltr: true },
        { label: "Room type", value: roomName(ctx, "en") },
        ...(bed ? [{ label: "Beds", value: bed }] : []),
        { label: "Room", value: b.room?.room_number ? `Room ${b.room.room_number}` : "None was assigned" },
        { label: "Check-in", value: longDate(b.check_in, "en") },
        { label: "Check-out", value: longDate(b.check_out, "en") },
        { label: "Nights", value: String(nightsOf(ctx)) },
        { label: "Guests", value: guestsLine(b.adults, b.children) },
        { label: "Booking total", value: `OMR ${formatTotal(b.total_omr)}` },
        ...(booked ? [{ label: "Booked on", value: booked }] : []),
      ],
    },
  ];

  if (addons.length > 0) {
    blocks.push({ type: "paragraph", text: "**Add-ons cancelled with it**" });
    blocks.push({
      type: "details",
      rows: addons.map((a) => ({ label: addonQuantityLabel(a, nightsOf(ctx), "en"), value: a.note?.trim() || "No longer needed" })),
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
    preheader: `${name} · ${b.guest_phone} · ${roomName(ctx, "en")} · ${compactRange(b.check_in, b.check_out)}`,
    blocks,
    footer: [`${ctx.settings.hotel.name_en} · ${ctx.settings.hotel.name_ar}`, "Internal notification — not sent to the guest."],
  });
  return { subject, html: rendered.html, text: rendered.text };
}
