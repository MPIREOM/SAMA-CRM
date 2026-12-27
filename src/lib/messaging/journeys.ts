// What the Automations page and the dashboard say about the automatic guest
// messages. Everything here is worked out from the rules the dispatcher itself
// uses (KIND_CHANNELS, isMarketingMessage, the "messaging" settings), so the
// page cannot say something else than what is sent. Pure: no I/O.
import type { AllSettings } from "@/lib/bk/types";
import { KIND_CHANNELS, MESSAGE_KINDS, isMarketingMessage, type Channel, type MessageKind } from "./types";

/** The five scheduled kinds, and the email after a guest cancels on the website (cancellation-notify.ts). */
export type JourneyKey = MessageKind | "cancellation";

/** `not_connected`: switched on, but the provider's keys are missing, so nothing leaves. */
export type ChannelState = "on" | "off" | "not_connected";

export interface JourneyChannel {
  channel: Channel;
  state: ChannelState;
  /** Goes only to guests who agreed to offers. */
  marketing: boolean;
}

export interface Journey {
  key: JourneyKey;
  channels: JourneyChannel[];
  /** At least one channel really sends it. */
  on: boolean;
}

export type JourneySettings = Pick<AllSettings["messaging"], "email_enabled" | "whatsapp_enabled">;
export type Connected = Record<Channel, boolean>;

export const JOURNEY_KEYS: readonly JourneyKey[] = [...MESSAGE_KINDS, "cancellation"];

export function guestJourneys(settings: JourneySettings, connected: Connected): Journey[] {
  const state = (channel: Channel): ChannelState => {
    const enabled = channel === "email" ? settings.email_enabled : settings.whatsapp_enabled;
    return !enabled ? "off" : connected[channel] ? "on" : "not_connected";
  };
  return JOURNEY_KEYS.map((key) => {
    const channels = (key === "cancellation" ? (["email"] as const) : KIND_CHANNELS[key]).map((channel) => ({
      channel,
      state: state(channel),
      marketing: isMarketingMessage(key, channel),
    }));
    return { key, channels, on: channels.some((c) => c.state === "on") };
  });
}
