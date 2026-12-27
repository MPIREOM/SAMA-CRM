// What the assistant's tools share: what they need from outside, what they
// give back, and the links and error texts they have in common.

import type { AddonSelection, AvailabilityRow, QuoteResult } from "@/lib/bk/types";
import type { HotelPicture } from "./pictures";

/** What the desk is told about a group that wants to book. */
export interface GroupRequest {
  guestName: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  rooms: { name: string; count: number; price: string }[];
  roomCount: number;
  meals: string[];
  discountPct: number;
  /** Whole rials, taxes and fees included. */
  total: string;
  normalTotal: string;
  notes: string;
}

export interface Handoff {
  reason: string;
  summary: string;
}

export interface ToolDeps {
  searchAvailability: (
    checkIn: string,
    checkOut: string,
    adults: number,
    children: number
  ) => Promise<{ rows: AvailabilityRow[]; error: null } | { rows: null; error: string }>;
  getQuote: (params: {
    roomTypeId: string;
    checkIn: string;
    checkOut: string;
    adults: number;
    children: number;
    addons?: AddonSelection[] | null;
  }) => Promise<{ quote: QuoteResult; error: null } | { quote: null; error: string }>;
  /** Active room types by slug: names, and how many each sleeps. */
  roomNames: Map<string, { en: string; ar: string; maxAdults: number; maxChildren: number }>;
  /** Rooms one booking on the website may hold. */
  maxRooms: number;
  /** Public origin of the guest site, no trailing slash. */
  siteOrigin: string;
  onHandoff: (handoff: Handoff) => Promise<void> | void;
  /** Alert the reservations team that a group wants to book; false when nobody could be reached. */
  onGroupRequest: (request: GroupRequest) => Promise<boolean>;
  /** Record that the guest wants no more offers. */
  onStopOffers: () => Promise<void>;
  /** Every picture the assistant may send. */
  pictures: HotelPicture[];
  /** WhatsApp will accept this file (it exists, right format, not too large). */
  pictureReachable: (url: string) => Promise<boolean>;
  /** Pictures chosen for this reply so far; the caller sends them after the text. */
  chosen: { pictures: HotelPicture[]; language: "en" | "ar" };
}

export interface ToolOutcome {
  content: string;
  isError: boolean;
}

export const AVAILABILITY_ERRORS: Record<string, string> = {
  invalid_dates: "The dates are not valid: check_out must be after check_in. Ask the guest to confirm the dates.",
  past_date: "The check-in date is in the past. Ask the guest for future dates.",
  too_many_nights: "The stay is longer than can be booked online. Hand over to staff for long stays.",
  unknown: "Availability could not be checked right now. Hand over to staff.",
};

export function bookingLink(origin: string, language: "en" | "ar", slug: string, q: { check_in: string; check_out: string; adults: number; children: number }): string {
  const params = new URLSearchParams({ checkin: q.check_in, checkout: q.check_out, adults: String(q.adults), children: String(q.children) });
  return `${origin}/${language}/book/${slug}?${params.toString()}`;
}
