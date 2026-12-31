// Internal "new booking" alert for the reservations desk. One English email
// per booking with everything staff need to act on it without opening the
// back-office: who, when, which room, what they asked for, what they will
// pay. Pure — no database, no providers — like the guest templates.
import { appOrigin } from "@/lib/app-url";
import { groupRef, moneyOf, sumMoney } from "@/lib/booking-engine/groups";
import { discountName, offerOfBooking } from "@/lib/booking-engine/offers";
import { formatOmr, formatTotal } from "@/lib/booking-engine/pricing";
import type { TemplateContext } from "../types";
import { itemisedRows } from "./confirmation";
import { whatsappLink } from "./context";
import { renderEmail, type Block } from "./email-shell";
import { addonLines, addonNote, addonQuantityLabel, bedChoice, bedOf, friendlyTime, guestName, isIncluded, longDate, messageRooms, nightsOf, roomName, typeName } from "./shared";

export interface StaffEmail {
  subject: string;
  html: string;
  text: string;
}

const SOURCE_LABEL: Record<string, string> = {
  website: "the website",
  staff: "the back-office",
  phone: "the phone",
  walk_in: "a walk-in",
  ota: "an OTA",
};

const STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  confirmed: "Confirmed",
  checked_in: "Checked in",
  checked_out: "Checked out",
  cancelled: "Cancelled",
  no_show: "No-show",
};

const ADDON_STATUS_LABEL: Record<string, string> = {
  requested: "requested — confirm with the guest",
  confirmed: "confirmed",
  done: "done",
  cancelled: "cancelled",
};

/** Newer ICU spells en-GB September "Sept"; the hotel's documents say "Sep" (same rule as `longDate`). */
function enGb(value: string): string {
  return value.replace(/\bSept\b/g, "Sep");
}

/** Back-office page of a booking. */
export function backOfficeBookingUrl(bookingId: string, base: string = appOrigin()): string {
  return `${base.replace(/\/$/, "")}/reservations/${encodeURIComponent(bookingId)}`;
}

/** "17–19 Sep 2026" · "28 Sep – 2 Oct 2026" · "30 Dec 2026 – 2 Jan 2027". */
export function compactRange(checkIn: string, checkOut: string): string {
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
    enGb(new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: "UTC", numberingSystem: "latn" }).format(new Date(`${d}T12:00:00Z`)));
  const [y1, m1] = checkIn.split("-");
  const [y2, m2] = checkOut.split("-");
  if (y1 === y2 && m1 === m2) return `${fmt(checkIn, { day: "numeric" })}–${fmt(checkOut, { day: "numeric", month: "short", year: "numeric" })}`;
  if (y1 === y2) return `${fmt(checkIn, { day: "numeric", month: "short" })} – ${fmt(checkOut, { day: "numeric", month: "short", year: "numeric" })}`;
  return `${fmt(checkIn, { day: "numeric", month: "short", year: "numeric" })} – ${fmt(checkOut, { day: "numeric", month: "short", year: "numeric" })}`;
}

/** ISO instant → "16 Sep 2026, 10:42" in hotel time. */
export function muscatStamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return enGb(
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Muscat",
      numberingSystem: "latn",
    }).format(d)
  );
}

function nightlyRatesLine(raw: unknown): string | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const parts: string[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { date, rate } = entry as { date?: unknown; rate?: unknown };
    const n = Number(rate);
    if (typeof date !== "string" || !Number.isFinite(n)) continue;
    const day = enGb(new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC", numberingSystem: "latn" }).format(new Date(`${date}T12:00:00Z`)));
    parts.push(`${day} ${formatOmr(n)}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function guestsLine(adults: number, children: number): string {
  const a = `${adults} ${adults === 1 ? "adult" : "adults"}`;
  return children > 0 ? `${a}, ${children} ${children === 1 ? "child" : "children"}` : a;
}

/** The guests of every room together. */
function allGuestsLine(ctx: TemplateContext): string {
  const rooms = messageRooms(ctx);
  return guestsLine(rooms.reduce((s, r) => s + r.adults, 0), rooms.reduce((s, r) => s + r.children, 0));
}

function totalOf(ctx: TemplateContext): string {
  return `OMR ${formatTotal(sumMoney(messageRooms(ctx).map(moneyOf)).total)}`;
}

export function staffNewBookingSubject(ctx: TemplateContext): string {
  const b = ctx.booking;
  return `New booking ${groupRef(b)} · ${roomName(ctx, "en")} · ${compactRange(b.check_in, b.check_out)} · ${totalOf(ctx)}`;
}

export interface StaffEmailOptions {
  /** Admin "send test": sample data, marked as such in the subject and the body. */
  test?: boolean;
}

export function buildStaffNewBooking(
  ctx: TemplateContext,
  backOfficeUrl: string = backOfficeBookingUrl(ctx.booking.id),
  options: StaffEmailOptions = {}
): StaffEmail {
  const b = ctx.booking;
  const times = ctx.settings.times;
  const name = guestName(ctx);
  const nights = nightsOf(ctx);
  const channel = (b.channel ?? "").trim();
  const source = channel || (SOURCE_LABEL[b.source] ?? b.source);
  const status = STATUS_LABEL[b.status] ?? b.status;
  const made = muscatStamp(b.created_at);
  const bed = bedChoice(ctx, "en");
  // Several rooms in one booking: one alert that lists them all.
  const rooms = messageRooms(ctx);
  const several = rooms.length > 1;
  const ref = groupRef(b);
  const guests = allGuestsLine(ctx);
  const addons = addonLines(rooms);
  const email = (b.guest_email ?? "").trim();
  const nationality = (b.nationality ?? "").trim();
  const requests = (b.special_requests ?? "").trim();
  const notes = (b.internal_notes ?? "").trim();
  const promo = (rooms.find((r) => r.promo_code)?.promo_code ?? "").trim();
  const offer = discountName(rooms.map((r) => offerOfBooking(r.offer)), null, "en");
  const nightly = rooms
    .map((r) => {
      const line = nightlyRatesLine(r.nightly_rates);
      return line && several ? `Room ${Number(r.group_no ?? 1)}: ${line}` : line;
    })
    .filter(Boolean)
    .join(" | ");

  const stayRows: { label: string; value: string; ltr?: boolean }[] = [
    { label: "Booking ref", value: ref, ltr: true },
    ...(channel && b.channel_ref ? [{ label: `${channel} number`, value: b.channel_ref, ltr: true }] : []),
    { label: "Status", value: status },
    ...(several
      ? rooms.map((r) => ({
          label: `Room ${Number(r.group_no ?? 1)}`,
          value: [typeName(r, "en"), bedOf(r, "en"), guestsLine(r.adults, r.children), r.room?.room_number ? `Room ${r.room.room_number}` : "room not assigned yet", r.ref].filter(Boolean).join(" · "),
        }))
      : [
          { label: "Room type", value: roomName(ctx, "en") },
          ...(bed ? [{ label: "Beds", value: bed }] : []),
          { label: "Room", value: b.room?.room_number ? `Room ${b.room.room_number}` : "Not assigned yet" },
        ]),
    { label: "Check-in", value: `${longDate(b.check_in, "en")} · from ${friendlyTime(times.check_in, "en")}` },
    { label: "Check-out", value: `${longDate(b.check_out, "en")} · by ${friendlyTime(times.check_out, "en")}` },
    { label: "Nights", value: String(nights) },
    { label: "Guests", value: guests },
    ...(offer ? [{ label: "Offer", value: offer }] : []),
    ...(promo ? [{ label: "Promo code", value: promo, ltr: true }] : []),
  ];

  const guestRows: { label: string; value: string; ltr?: boolean }[] = [
    { label: "Name", value: name },
    { label: "Mobile", value: b.guest_phone || "—", ltr: true },
    { label: "Email", value: email || "—", ltr: true },
    { label: "Nationality", value: nationality || "—" },
    { label: "Messages in", value: b.preferred_lang === "ar" ? "Arabic" : "English" },
  ];

  const blocks: Block[] = [
    ...(options.test
      ? [{ type: "callout", title: "Test message — not a real booking", text: "Sent from Messaging → New-booking alert → Send test with sample data. Nothing needs to be done." } satisfies Block]
      : []),
    { type: "heading", text: `New booking ${ref}` },
    {
      type: "paragraph",
      text: `Made from ${source}${made ? ` on ${made} (Muscat time)` : ""}. Status: ${status}. ${
        channel
          ? `The price is the one ${channel} charged; check there whether the guest has already paid. ${b.guest_phone ? "On WhatsApp the guest gets the hotel's arrival guide before the stay and a thank-you after it." : "There is no phone number, so the guest gets no WhatsApp messages: add it on the booking page."}`
          : "Pay at the hotel — nothing has been charged. The guest's confirmation goes out separately — the send log shows whether it was delivered."
      }${several ? ` The guest booked ${rooms.length} rooms together. In the back-office each room is its own booking, linked to the others, so check in and assign each one as usual.` : ""}`,
    },
    {
      type: "callout",
      title: `${name} · ${nights} ${nights === 1 ? "night" : "nights"} · ${totalOf(ctx)}`,
      text: `${roomName(ctx, "en")}${bed && !several ? ` (${bed})` : ""} · ${compactRange(b.check_in, b.check_out)} · ${guests}`,
    },
    { type: "paragraph", text: "**Guest**" },
    { type: "details", rows: guestRows },
    { type: "paragraph", text: "**Stay**" },
    { type: "details", rows: stayRows },
  ];

  if (addons.length > 0) {
    blocks.push({ type: "paragraph", text: "**Add-ons to arrange**" });
    blocks.push({
      type: "details",
      rows: addons.map((a) => ({
        label: addonQuantityLabel(a, "en"),
        value: isIncluded(a.row)
          ? `included in the offer, the guest pays nothing for it${a.row.status === "requested" ? "" : ` · ${ADDON_STATUS_LABEL[a.row.status] ?? a.row.status}`}`
          : `${addonNote(a, "en") ? `${addonNote(a, "en")} · ` : ""}${ADDON_STATUS_LABEL[a.row.status] ?? a.row.status} · OMR ${formatOmr(a.total)}`,
      })),
    });
  }

  blocks.push({ type: "paragraph", text: requests ? `**Special requests:** ${requests}` : "**Special requests:** none." });
  if (notes) blocks.push({ type: "paragraph", text: `**Internal notes (staff):** ${notes}` });

  blocks.push({ type: "paragraph", text: "**Price**" });
  blocks.push(itemisedRows(ctx, "en"));
  if (nightly) blocks.push({ type: "small", text: `Nightly rates: ${nightly}` });

  blocks.push({
    type: "buttons",
    buttons: [
      { label: "Open in the back-office", url: backOfficeUrl },
      ...(b.guest_phone ? [{ label: "WhatsApp the guest", url: whatsappLink(b.guest_phone), secondary: true }] : []),
    ],
  });
  blocks.push({ type: "divider" });
  blocks.push({
    type: "small",
    text: "Sent automatically the moment a booking is made. Change the address or switch it off under Messaging → New-booking alert.",
  });

  const subject = options.test ? `TEST · ${staffNewBookingSubject(ctx)}` : staffNewBookingSubject(ctx);
  const rendered = renderEmail({
    locale: "en",
    title: subject,
    preheader: `${name} · ${b.guest_phone ? `${b.guest_phone} · ` : ""}${roomName(ctx, "en")} · ${compactRange(b.check_in, b.check_out)} · ${guests}`,
    blocks,
    footer: [`${ctx.settings.hotel.name_en} · ${ctx.settings.hotel.name_ar}`, "Internal notification — not sent to the guest."],
  });
  return { subject, html: rendered.html, text: rendered.text };
}
