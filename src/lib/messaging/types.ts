// Shared types for the guest messaging module. Pure — safe to import from
// templates, tests and the back-office preview screen.
import type { BookingWithRelations } from "@/lib/bk/bookings";
import type { AllSettings } from "@/lib/bk/types";

export type MessageKind = "confirmation" | "pre_arrival" | "check_in_day" | "post_stay" | "return_offer";
export type Channel = "email" | "whatsapp";
export type Locale = "en" | "ar";

export const MESSAGE_KINDS: readonly MessageKind[] = ["confirmation", "pre_arrival", "check_in_day", "post_stay", "return_offer"];
export const CHANNELS: readonly Channel[] = ["email", "whatsapp"];

/** Channels a kind goes out on. The check-in day guide and the one-month offer are WhatsApp only. */
export const KIND_CHANNELS: Record<MessageKind, readonly Channel[]> = {
  confirmation: CHANNELS,
  pre_arrival: CHANNELS,
  check_in_day: ["whatsapp"],
  post_stay: CHANNELS,
  return_offer: ["whatsapp"],
};

/**
 * What a guest of a booking channel can get, on WhatsApp only: never the
 * confirmation, whose terms are the website's. The two marketing kinds still
 * need the guest's own yes.
 */
export const CHANNEL_GUEST_KINDS: readonly MessageKind[] = ["pre_arrival", "check_in_day", "post_stay", "return_offer"];

/**
 * Meta template category per kind. Confirmation, pre-arrival and the post-stay
 * thank-you (about one named stay, no offer) are utility. The check-in day
 * guide recommends the zipline and the coffee shop, and the one-month message
 * carries the returning-guest code: Meta counts both as marketing.
 */
export type MessageCategory = "UTILITY" | "MARKETING";
export const MESSAGE_KIND_CATEGORY: Record<MessageKind, MessageCategory> = {
  confirmation: "UTILITY",
  pre_arrival: "UTILITY",
  check_in_day: "MARKETING",
  post_stay: "UTILITY",
  return_offer: "MARKETING",
};

/**
 * Does this message need the guest's marketing consent (see /terms)? Follows
 * the content of each channel: the post-stay EMAIL still carries the SAMA10
 * offer, the post-stay WhatsApp message does not.
 */
export function isMarketingMessage(kind: string, channel: string): boolean {
  if (!isMessageKind(kind)) return false;
  if (kind === "post_stay" && channel === "email") return true;
  return MESSAGE_KIND_CATEGORY[kind] === "MARKETING";
}

export interface DispatchSummary {
  picked: number;
  sent: number;
  failed: number;
  stubbed: number;
  skipped: number;
  errors: string[];
}

/** Links a template may point the guest to. All absolute URLs, never empty. */
export interface TemplateLinks {
  /** Guest booking page with its HMAC token (bookingUrl). */
  booking: string;
  /** Guest manage page (cancel / change request) with the same token. */
  manage: string;
  /** Google Maps directions (settings.contact.maps_link). */
  maps: string;
  /** Primary review link: Google → TripAdvisor → website. */
  review: string;
  google: string | null;
  tripadvisor: string | null;
  website: string;
  whatsapp: string;
}

export interface TemplateContext {
  booking: BookingWithRelations;
  settings: AllSettings;
  links: TemplateLinks;
}

export interface WhatsAppMessage {
  templateName: string;
  langCode: Locale;
  params: string[];
  /** The Meta template body with {{n}} substituted — what the guest reads. Used for logs / CRM inbox. */
  body: string;
  /** The approved version this one replaces: sent while Meta has not approved `templateName` yet. */
  previous?: { templateName: string; body: string };
}

export interface EmailMessage {
  subject: string;
  html: string;
  text: string;
}

export interface BuiltMessage {
  whatsapp: WhatsAppMessage;
  /** null for kinds that go by WhatsApp only (KIND_CHANNELS). */
  email: EmailMessage | null;
}

export type MessagePreview =
  | ({ channel: "whatsapp"; kind: MessageKind; locale: Locale } & WhatsAppMessage)
  | ({ channel: "email"; kind: MessageKind; locale: Locale } & EmailMessage);

export function isMessageKind(value: unknown): value is MessageKind {
  return typeof value === "string" && (MESSAGE_KINDS as readonly string[]).includes(value);
}

export function isChannel(value: unknown): value is Channel {
  return typeof value === "string" && (CHANNELS as readonly string[]).includes(value);
}

export function toLocale(value: string | null | undefined): Locale {
  return value === "ar" ? "ar" : "en";
}
