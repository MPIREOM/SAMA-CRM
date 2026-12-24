// Rules for the video behind the home-page headline. Client-safe and pure:
// the guest component (src/components/guest/hero-video.tsx) and the staff
// upload (src/components/admin/website/video-slots.tsx) both read from here.

/** Staff uploads: the clip reaches every visitor, so it has to be small already. */
export const MAX_VIDEO_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_SECONDS = 60;
/** MP4 only: the one format every phone and browser plays. */
export const VIDEO_TYPE = "video/mp4";

export interface HeroVideoSources {
  /** Landscape clip, "" when none. */
  wide: string;
  /** Upright clip, "" when none. */
  phone: string;
}

/**
 * Which clip fits this screen; "" means keep the photo.
 * Upright screens use the upright clip and settle for the landscape one (its
 * middle still fills the screen). Wide screens never use the upright clip:
 * two thirds of it would be cut away and the rest enlarged.
 */
export function pickHeroVideo({ wide, phone }: HeroVideoSources, uprightScreen: boolean): string {
  return uprightScreen ? phone || wide : wide;
}

export interface VisitorConditions {
  reducedMotion: boolean;
  /** Data saver switched on in the browser or phone. */
  saveData?: boolean;
  /** Network Information API; undefined where the browser has none (Safari, Firefox). */
  effectiveType?: string;
}

/** Whether the clip may start by itself. Visitors who asked for less motion or less data, or are on a slow line, keep the photo and get a Play button. */
export function mayPlayHeroVideo({ reducedMotion, saveData, effectiveType }: VisitorConditions): boolean {
  if (reducedMotion || saveData) return false;
  return effectiveType === undefined || effectiveType === "4g";
}

export interface HeroVideoState {
  /** Frames are moving right now. */
  playing: boolean;
  /** The clip has been seen on this page, so it covers the photo. */
  shown: boolean;
  /** It did not start by itself: held back by our rules, refused by the phone, or late. */
  offered: boolean;
}

/** What the button over the hero does; null while there is nothing to press yet. */
export function heroVideoButton({ playing, shown, offered }: HeroVideoState): "pause" | "play" | null {
  if (playing) return "pause";
  return shown || offered ? "play" : null;
}

export type VideoProblem = "type" | "size" | "length" | "upright" | "unreadable";

/** What is wrong with a clip staff picked, or null when it can go up. */
export function videoProblem(
  file: { type: string; size: number },
  /** null when the browser could not read the clip. */
  clip: { width: number; height: number; seconds: number } | null,
  slot: "home_hero" | "home_hero_phone"
): VideoProblem | null {
  if (file.type !== VIDEO_TYPE) return "type";
  if (file.size > MAX_VIDEO_BYTES) return "size";
  if (!clip || !clip.width || !clip.height) return "unreadable";
  if (clip.seconds > MAX_VIDEO_SECONDS) return "length";
  if (slot === "home_hero" && clip.height > clip.width) return "upright";
  return null;
}
