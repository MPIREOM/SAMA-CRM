// Rules for the video behind the home-page headline. Client-safe and pure:
// the guest component (src/components/guest/hero-video.tsx) and the staff
// upload (src/components/admin/website/video-slots.tsx) both read from here.

/** Staff uploads: the clip reaches every visitor, so it has to be small already. */
export const MAX_VIDEO_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_SECONDS = 60;
/** MP4 only: the one format every phone and browser plays. */
export const VIDEO_TYPE = "video/mp4";

/** A clip changes under the words, so its lower part is shaded a little more. The page lays the same shade over the clip's still. */
export const HERO_CLIP_SHADE = "absolute inset-0 bg-gradient-to-t from-ink/35 from-0% via-ink/35 via-40% to-transparent to-60%";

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

/** The photo stays for visitors who asked for less motion or less data, or are on a slow line. */
export function mayPlayHeroVideo({ reducedMotion, saveData, effectiveType }: VisitorConditions): boolean {
  if (reducedMotion || saveData) return false;
  return effectiveType === undefined || effectiveType === "4g";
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
