// The home page headline that comes up from behind the hotel while the drone
// climbs (DECISIONS 78). Pure numbers; src/components/guest/hero-video.tsx
// applies them and `.g-rise-*` in globals.css lays the words out.
//
// Everything here was measured on ONE clip, the 1080 x 1920 one shipped with
// the site. Another clip shows another roof, so it gets the plain headline.

export const RISE_CLIP = {
  src: "/images/video/home-phone.mp4",
  /** The clip's own first picture: what a phone shows until the clip starts. */
  still: "/images/video/home-phone-still.jpg",
  width: 1080,
  height: 1920,
} as const;

/** Screens tall enough for two lines between the header and the roof. Keep in step with `.g-rise-*`. */
export const RISE_SCREEN = "(max-aspect-ratio: 4/5)";

/** Seconds of the clip: the words start to move, and come to rest. */
export const RISE_START = 0.8;
export const RISE_END = 6.4;

/** Longer lines would reach the header. */
const MAX_LETTERS = 40;

/** The clip's first picture when the phone slot holds our own clip, else "" (the photo stays). */
export function phoneStill(phoneClip: string): string {
  return phoneClip === RISE_CLIP.src ? RISE_CLIP.still : "";
}

export function headlineRises(phoneClip: string, title: string): boolean {
  return phoneClip === RISE_CLIP.src && title.trim().length <= MAX_LETTERS;
}

/** How much of the way up is still to go at this second of the clip: 1 behind the building, 0 at rest. */
export function riseLeft(seconds: number): number {
  const p = Math.min(1, Math.max(0, (seconds - RISE_START) / (RISE_END - RISE_START)));
  return (1 + Math.cos(Math.PI * p)) / 2;
}

/** Top edge of the words when hidden, as a share of the clip's height: just under the roof terrace. */
export const HIDDEN_TOP = 0.472;

// The skyline from left to right, in pixels of the clip at second 1: x, y and
// the part of the picture the corner belongs to. The camera climbs, so the
// parts drift by a few pixels, each at its own pace.
type Part = "outsideLeft" | "leftTower" | "centre" | "rightTower" | "outsideRight";
const SKYLINE: readonly (readonly [number, number, Part])[] = [
  [0, 1000, "outsideLeft"],
  [167, 954, "outsideLeft"],
  [201, 954, "outsideLeft"],
  [201, 888, "leftTower"],
  [266, 888, "leftTower"],
  [273, 896, "leftTower"],
  [296, 899, "leftTower"],
  [296, 900, "centre"],
  [396, 900, "centre"],
  [396, 860, "centre"],
  [521, 859, "centre"],
  [521, 833, "centre"],
  [562, 833, "centre"],
  [562, 859, "centre"],
  [687, 860, "centre"],
  [687, 897, "centre"],
  [802, 897, "centre"],
  [812, 907, "centre"],
  [816, 900, "rightTower"],
  [830, 883, "rightTower"],
  [887, 882, "rightTower"],
  [887, 948, "outsideRight"],
  [925, 950, "outsideRight"],
  [1080, 1000, "outsideRight"],
];
const DRIFT_AT = [1, 3, 5, 6.5] as const;
const DRIFT: Record<Part, readonly number[]> = {
  outsideLeft: [0, -5, -11, -20],
  leftTower: [0, -2, -6, -9],
  centre: [0, 1, 4, 5],
  rightTower: [0, -1, -4, -6],
  outsideRight: [0, -6, -13, -15],
};

function driftOf(part: Part, seconds: number): number {
  const d = DRIFT[part];
  const last = DRIFT_AT.length - 1;
  if (seconds <= DRIFT_AT[0]) return d[0];
  if (seconds >= DRIFT_AT[last]) return d[last];
  const i = DRIFT_AT.findIndex((t) => t > seconds);
  const share = (seconds - DRIFT_AT[i - 1]) / (DRIFT_AT[i] - DRIFT_AT[i - 1]);
  return d[i - 1] + (d[i] - d[i - 1]) * share;
}

/** The sky above the building as a CSS clip-path, for a box laid exactly over the clip. */
export function skyClipPath(seconds: number): string {
  const corners = SKYLINE.map(([x, y, part]) => {
    const left = (x / RISE_CLIP.width) * 100;
    const top = ((y + driftOf(part, seconds)) / RISE_CLIP.height) * 100;
    return `${left.toFixed(2)}% ${top.toFixed(3)}%`;
  });
  return `polygon(0% 0%, ${corners.join(", ")}, 100% 0%)`;
}
