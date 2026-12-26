// The pictures the assistant may send: exactly the ones the guest site shows
// now — each room type's gallery and the photo slots staff fill on /website —
// so changing a photo there changes what guests get here. Pure: no database,
// no network.
//
// A gallery stores only file names, so what each shipped photo shows is written
// down below, from looking at it. A photo staff add later has no description:
// in a room gallery or a slot about one thing it goes by that name, anywhere
// else it is left out, because the assistant cannot tell what it shows.

import type { BkRoomType } from "@/lib/database.types";
import type { Localized } from "@/lib/i18n";
import { SITE_IMAGE_SLOTS, isAllowedImageSrc, siteImage, siteSectionShown, type SiteImageKey, type SiteSectionKey, type SiteSettings } from "@/lib/bk/site-content";

export const MAX_PICTURES_PER_REPLY = 3;

export interface HotelPicture {
  /** What the model names it by. */
  id: string;
  url: string;
  /** Sent under the picture, in the guest's language. */
  caption: Localized;
  /** Page of the guest site that shows it, without the language ("" = home). */
  page: string;
}

interface Known extends Localized {
  /** The gallery this photo really belongs to, when another type borrows it. */
  room?: string;
  /** The bed it shows, for the photos a suite may use (see SUITE_BEDS). */
  bed?: BedKind;
}

export type BedKind = "king" | "twin";

const H = "/images/hotel/";
const R = "/images/rooms/";

const KNOWN: Record<string, Known> = {
  // Rooms (the room's own name goes in front)
  [`${R}chalet/1.jpg`]: { en: "king bed", ar: "سرير كينغ" },
  [`${R}chalet/2.jpg`]: { en: "sofa and coffee table", ar: "الأريكة وطاولة القهوة" },
  [`${R}chalet/3.jpg`]: { en: "king bed and wardrobe", ar: "سرير كينغ وخزانة الملابس" },
  [`${R}chalet/4.jpg`]: { en: "TV, dressing table and armchair", ar: "التلفاز وطاولة الزينة والكرسي" },
  [`${R}chalet/5.jpg`]: { en: "outdoor table and chairs", ar: "الجلسة الخارجية" },
  [`${R}chalet/6.jpg`]: { en: "the row of stone chalets from outside", ar: "صف الشاليهات الحجرية من الخارج" },
  [`${R}deluxe-city-view/1.jpg`]: { en: "king bed, dressing table and armchair", ar: "سرير كينغ وطاولة الزينة والكرسي" },
  [`${R}deluxe-city-view/2.jpg`]: { en: "king bed and the balcony door", ar: "سرير كينغ وباب الشرفة", bed: "king" },
  [`${R}deluxe-city-view/3.jpg`]: { en: "king bed", ar: "سرير كينغ" },
  [`${R}deluxe-city-view/4.jpg`]: { en: "king bed", ar: "سرير كينغ" },
  "/bk-room-images/deluxe-city-view/1788935156531-20230808-160153722-iOS.jpg": { en: "twin beds", ar: "سريران منفصلان", bed: "twin" },
  [`${R}deluxe-mountain-view/1.jpg`]: { en: "twin beds and the balcony", ar: "سريران منفصلان والشرفة", bed: "twin" },
  [`${R}deluxe-mountain-view/2.jpg`]: { en: "king bed and the balcony with the view", ar: "سرير كينغ والشرفة مع الإطلالة", bed: "king" },
  [`${R}deluxe-mountain-view/3.jpg`]: { en: "table and chairs on the balcony", ar: "الجلسة على الشرفة", room: "deluxe-mountain-view" },
  [`${R}deluxe-mountain-view/4.jpg`]: { en: "armchair by the windows", ar: "الكرسي بجوار النوافذ" },
  [`${R}family-deluxe/1.jpg`]: { en: "king bed", ar: "سرير كينغ" },
  [`${R}family-deluxe/2.jpg`]: { en: "sitting area by the window", ar: "ركن الجلوس بجوار النافذة" },
  [`${R}family-deluxe/3.jpg`]: { en: "sitting area with the mountain behind", ar: "ركن الجلوس والجبل في الخلف" },
  [`${R}family-deluxe/4.jpg`]: { en: "sitting area and desk", ar: "ركن الجلوس والمكتب" },
  [`${R}family-deluxe/5.jpg`]: { en: "sofa and day bed", ar: "الأريكة والسرير النهاري" },
  [`${R}sama-suite-city-view/1.jpg`]: { en: "glass-walled sitting area with the view", ar: "ركن الجلوس الزجاجي مع الإطلالة" },
  [`${R}sama-suite-city-view/2.jpg`]: { en: "sitting area and desk", ar: "ركن الجلوس والمكتب" },
  // The Deluxe City View photo; the owner confirmed the suite's king bedroom looks the same.
  [`${R}sama-suite-city-view/3.jpg`]: { en: "the bedroom with the king bed", ar: "غرفة النوم بسرير كينغ", bed: "king" },
  [`${R}sama-suite-city-view/4.jpg`]: { en: "TV and desk", ar: "التلفاز والمكتب" },
  [`${R}sama-suite-mountain-view/1.jpg`]: { en: "sitting area by the window", ar: "ركن الجلوس بجوار النافذة" },
  // A Deluxe balcony: shown as the suite's it could mislead, so it is not sent.
  [`${R}sama-suite-mountain-view/2.jpg`]: { en: "table and chairs on the balcony", ar: "الجلسة على الشرفة", room: "deluxe-mountain-view" },
  [`${R}sama-suite-mountain-view/3.jpg`]: { en: "sitting area and the view from the window", ar: "ركن الجلوس والإطلالة من النافذة" },
  [`${R}sama-suite-mountain-view/4.jpg`]: { en: "TV and desk", ar: "التلفاز والمكتب" },

  // Hotel (staff can put any of these in a website slot)
  [`${H}aerial.jpg`]: { en: "The hotel grounds from the air during an event", ar: "ساحات الفندق من الجو خلال فعالية" },
  [`${H}aerial-2.jpg`]: { en: "The hotel and its grounds from the air", ar: "الفندق وساحاته من الجو" },
  [`${H}aerial-canyon.jpg`]: { en: "The hotel on the edge of the canyon, from the air", ar: "الفندق على حافة الوادي من الجو" },
  [`${H}aerial-canyon-pool.jpg`]: { en: "The pool and the canyon behind it", ar: "المسبح والوادي خلفه" },
  [`${H}aerial-hotel.jpg`]: { en: "The hotel, the chalets and the pool", ar: "الفندق والشاليهات والمسبح" },
  [`${H}bbq.jpg`]: { en: "Skewers on the charcoal grill", ar: "المشاكيك على الفحم" },
  [`${H}bbq-2.jpg`]: { en: "Skewers on the charcoal grill", ar: "المشاكيك على الفحم" },
  [`${H}bbq-new.jpg`]: { en: "The outdoor barbecue corner", ar: "ركن الشواء الخارجي" },
  [`${H}bougainvillea.jpg`]: { en: "Outdoor seating beside the bougainvillea", ar: "جلسة خارجية بجوار الجهنمية" },
  [`${H}buffet.jpg`]: { en: "An open buffet", ar: "بوفيه مفتوح" },
  [`${H}canyon-park.jpg`]: { en: "The children's park above the canyon", ar: "حديقة الأطفال المطلة على الوادي" },
  [`${H}canyon-view.jpg`]: { en: "The canyon view", ar: "الإطلالة على الوادي" },
  [`${H}chalet-exterior.jpg`]: { en: "The traditional majlis from outside", ar: "المجلس التقليدي من الخارج" },
  [`${H}chalets-courtyard.jpg`]: { en: "The row of stone chalets from outside", ar: "صف الشاليهات الحجرية من الخارج" },
  [`${H}courtyard.jpg`]: { en: "The hotel's outdoor terrace", ar: "التراس الخارجي للفندق" },
  [`${H}entrance.jpg`]: { en: "The entrance of a chalet", ar: "مدخل أحد الشاليهات" },
  [`${H}exterior.jpg`]: { en: "The pool with the hotel behind it", ar: "المسبح والفندق خلفه" },
  [`${H}flowers-wall.jpg`]: { en: "Flower beds beside the chalets", ar: "أحواض الزهور بجوار الشاليهات" },
  [`${H}garden.jpg`]: { en: "The garden and terrace", ar: "الحديقة والتراس" },
  [`${H}grasses-sign.jpg`]: { en: "The garden at the edge of the hotel", ar: "الحديقة عند طرف الفندق" },
  [`${H}gym.jpg`]: { en: "The fitness centre", ar: "صالة اللياقة" },
  [`${H}gym-2.jpg`]: { en: "The fitness centre", ar: "صالة اللياقة" },
  [`${H}hotel-building.jpg`]: { en: "The hotel building", ar: "مبنى الفندق" },
  [`${H}hotel-pool.jpg`]: { en: "The pool with the hotel behind it", ar: "المسبح والفندق خلفه" },
  [`${H}kids-park.jpg`]: { en: "The children's park", ar: "حديقة الأطفال" },
  [`${H}kids-park-2.jpg`]: { en: "The children's park", ar: "حديقة الأطفال" },
  [`${H}kids-park-new.jpg`]: { en: "The children's park", ar: "حديقة الأطفال" },
  [`${H}lobby.jpg`]: { en: "The Peak coffee shop", ar: "مقهى ذا بيك" },
  [`${H}majlis.jpg`]: { en: "The traditional majlis", ar: "المجلس التقليدي" },
  [`${H}peak-1.jpg`]: { en: "Tables at The Peak coffee shop", ar: "الطاولات في مقهى ذا بيك" },
  [`${H}peak-2.jpg`]: { en: "Sofas and the counter at The Peak coffee shop", ar: "الجلسات والكاونتر في مقهى ذا بيك" },
  [`${H}peak-3.jpg`]: { en: "A table for two at The Peak coffee shop", ar: "طاولة لشخصين في مقهى ذا بيك" },
  [`${H}peak-4.jpg`]: { en: "Inside The Peak coffee shop", ar: "مقهى ذا بيك من الداخل" },
  [`${H}peak-5.jpg`]: { en: "A table by the window at The Peak coffee shop", ar: "طاولة بجوار النافذة في مقهى ذا بيك" },
  [`${H}pergola.jpg`]: { en: "The outdoor pergola", ar: "البرجولة الخارجية" },
  [`${H}pergola-seating.jpg`]: { en: "Outdoor seating under the pergola", ar: "الجلسات الخارجية تحت البرجولة" },
  [`${H}pergola-top.jpg`]: { en: "The outdoor pergola from above", ar: "البرجولة الخارجية من الأعلى" },
  [`${H}pool-2.jpg`]: { en: "The pool", ar: "المسبح" },
  [`${H}pool-above.jpg`]: { en: "The pool", ar: "المسبح" },
  [`${H}pool-child.jpg`]: { en: "Beside the pool", ar: "بجوار المسبح" },
  [`${H}pool-family.jpg`]: { en: "Sun loungers beside the pool", ar: "كراسي الاستلقاء بجوار المسبح" },
  [`${H}pool-hotel.jpg`]: { en: "The pool with the hotel behind it", ar: "المسبح والفندق خلفه" },
  [`${H}pool-morning.jpg`]: { en: "The pool", ar: "المسبح" },
  [`${H}pool-terrace.jpg`]: { en: "Outdoor seating near the pool", ar: "جلسة خارجية قرب المسبح" },
  [`${H}pool-top.jpg`]: { en: "The pool from above", ar: "المسبح من الأعلى" },
  [`${H}pool-wide.jpg`]: { en: "The pool and its surroundings", ar: "المسبح وما حوله" },
  [`${H}restaurant.jpg`]: { en: "Sama Restaurant", ar: "مطعم سما" },
  [`${H}restaurant-2.jpg`]: { en: "Sama Restaurant", ar: "مطعم سما" },
  [`${H}restaurant-detail.jpg`]: { en: "A table at Sama Restaurant", ar: "طاولة في مطعم سما" },
  [`${H}restaurant-new.jpg`]: { en: "Sama Restaurant", ar: "مطعم سما" },
  [`${H}restaurant-tables.jpg`]: { en: "A table at Sama Restaurant", ar: "طاولة في مطعم سما" },
  [`${H}restaurant-view.jpg`]: { en: "A table by the window at Sama Restaurant", ar: "طاولة بجوار النافذة في مطعم سما" },
  [`${H}rosemary.jpg`]: { en: "Rosemary in the hotel garden", ar: "إكليل الجبل في حديقة الفندق" },
  [`${H}roses.jpg`]: { en: "Roses in the hotel garden", ar: "الورد في حديقة الفندق" },
  [`${H}sama-sign.jpg`]: { en: "The terrace at the edge of the canyon", ar: "التراس على حافة الوادي" },
  [`${H}sign-sunset.jpg`]: { en: "Sunset from the hotel terrace", ar: "الغروب من تراس الفندق" },
  [`${H}sunroom.jpg`]: { en: "A glass-walled sitting area", ar: "ركن جلوس زجاجي" },
  [`${H}sunset-chalets.jpg`]: { en: "Sunset over the hotel and the mountains", ar: "الغروب فوق الفندق والجبال" },
  [`${H}terrace-evening.jpg`]: { en: "The hotel terrace in the evening", ar: "تراس الفندق مساءً" },
  [`${H}terrace-sunset.jpg`]: { en: "Terrace seating at sunset", ar: "جلسات التراس وقت الغروب" },
  [`${H}terraces.jpg`]: { en: "The canyon and the terraced villages at sunset", ar: "الوادي والقرى المدرّجة وقت الغروب" },
  [`${H}terraces-2.jpg`]: { en: "A terraced village across the canyon", ar: "قرية مدرّجة على الجانب الآخر من الوادي" },
  [`${H}terraces-kids.jpg`]: { en: "The children's park and the mountains", ar: "حديقة الأطفال والجبال" },
  [`${H}viewpoint.jpg`]: { en: "The viewpoint at the edge of the hotel", ar: "المطل عند طرف الفندق" },
};

/**
 * A Sama Suite has two bedrooms, one with a king bed and one with twin beds,
 * and both look like the Deluxe rooms (the owner, 24 Dec). So a bedroom the
 * suite's own gallery does not show is taken from the gallery of the Deluxe
 * type on the same side — once the suite's record names both beds, so that the
 * pictures and the room facts never tell a guest two different things.
 */
const SUITE_BEDS: Record<string, string> = {
  "sama-suite-city-view": "deluxe-city-view",
  "sama-suite-mountain-view": "deluxe-mountain-view",
};

const BEDROOM: Record<BedKind, Localized> = {
  king: { en: "the bedroom with the king bed", ar: "غرفة النوم بسرير كينغ" },
  twin: { en: "the bedroom with twin beds", ar: "غرفة النوم بسريرين منفصلين" },
};

/** The same photo shipped under two names, so a guest never gets it twice. */
const SAME_PHOTO: Record<string, string> = { [`${H}chalets-courtyard.jpg`]: `${R}chalet/6.jpg` };

/** Slots about one thing: a photo staff upload there shows that thing. */
const SLOT_SUBJECT: Partial<Record<SiteImageKey, Localized>> = {
  home_experience_peak: { en: "The Peak coffee shop", ar: "مقهى ذا بيك" },
  home_experience_pool: { en: "The pool", ar: "المسبح" },
  home_experience_terraces: { en: "The terraced villages", ar: "القرى المدرّجة" },
  home_facility_pool: { en: "The pool", ar: "المسبح" },
  home_facility_restaurant: { en: "Sama Restaurant", ar: "مطعم سما" },
  home_facility_kids: { en: "The children's park", ar: "حديقة الأطفال" },
  home_facility_gym: { en: "The fitness centre", ar: "صالة اللياقة" },
  home_facility_peak: { en: "The Peak coffee shop", ar: "مقهى ذا بيك" },
  home_facility_majlis: { en: "The traditional majlis", ar: "المجلس التقليدي" },
  peak_hero: { en: "The Peak coffee shop", ar: "مقهى ذا بيك" },
  peak_1: { en: "The Peak coffee shop", ar: "مقهى ذا بيك" },
  peak_2: { en: "The Peak coffee shop", ar: "مقهى ذا بيك" },
  peak_3: { en: "The Peak coffee shop", ar: "مقهى ذا بيك" },
  // Empty unless staff set one: the page then borrows a photo of the hotel, which is not the zipline.
  apex_hero: { en: "APEX Zipline", ar: "أبكس زيبلاين" },
};

const SLOT_SECTION: [prefix: string, section: SiteSectionKey][] = [
  ["home_welcome_", "welcome"],
  ["home_experience_", "experiences"],
  ["home_facility_", "facilities"],
  ["home_location", "location"],
  ["home_closing", "closing"],
];

const PAGE_PATH: Record<string, string> = { home: "", rooms: "rooms", peak: "the-peak", apex: "apex-zipline", groups: "groups", contact: "contact", policies: "policies" };

/** Uploads are known by their storage path, whatever the host in front of it. */
function knownAs(src: string): Known | undefined {
  const at = src.indexOf("/bk-room-images/");
  return KNOWN[at >= 0 ? src.slice(at) : src];
}

/** WhatsApp shows JPEG and PNG only; the back-office also accepts WebP and AVIF. */
function sendable(src: string): boolean {
  return isAllowedImageSrc(src) && /\.(jpe?g|png)$/i.test(src.split("?")[0]);
}

export function buildPictures(
  roomTypes: Pick<BkRoomType, "slug" | "name_en" | "name_ar" | "images" | "bed_config_en">[],
  site: SiteSettings | null | undefined,
  siteOrigin: string
): HotelPicture[] {
  const out: HotelPicture[] = [];
  const seen = new Set<string>();
  const absolute = (src: string) => (src.startsWith("/") ? `${siteOrigin}${src}` : src);
  const add = (src: string, picture: Omit<HotelPicture, "url">) => {
    const same = SAME_PHOTO[src] ?? src;
    if (seen.has(same)) return;
    seen.add(same);
    out.push({ ...picture, url: absolute(src) });
  };

  for (const room of roomTypes) {
    (room.images ?? []).forEach((src, i) => {
      if (!sendable(src)) return;
      const known = knownAs(src);
      if (known?.room && known.room !== room.slug) return;
      add(src, {
        id: `${room.slug}-${i + 1}`,
        caption: known ? { en: `${room.name_en}: ${known.en}`, ar: `${room.name_ar}: ${known.ar}` } : { en: room.name_en, ar: room.name_ar },
        page: `rooms/${room.slug}`,
      });
    });

    const bothBeds = /king/i.test(room.bed_config_en ?? "") && /twin/i.test(room.bed_config_en ?? "");
    const deluxe = bothBeds ? roomTypes.find((r) => r.slug === SUITE_BEDS[room.slug]) : undefined;
    for (const bed of ["king", "twin"] as const) {
      const shows = (src: string) => sendable(src) && knownAs(src)?.bed === bed;
      if (!deluxe || (room.images ?? []).some(shows)) continue;
      const src = (deluxe.images ?? []).find(shows);
      if (!src) continue;
      // Not through `add`: the Deluxe type offers the same photo under its own name.
      out.push({
        id: `${room.slug}-${bed}-bedroom`,
        url: absolute(src),
        caption: { en: `${room.name_en}: ${BEDROOM[bed].en}`, ar: `${room.name_ar}: ${BEDROOM[bed].ar}` },
        page: `rooms/${room.slug}`,
      });
    }
  }

  for (const slot of SITE_IMAGE_SLOTS) {
    if (slot.page === "brand" || slot.page === "share") continue;
    const section = SLOT_SECTION.find(([prefix]) => slot.key.startsWith(prefix))?.[1];
    if (section && !siteSectionShown(site, section)) continue;
    const key = slot.key as SiteImageKey;
    const src = siteImage(site, key);
    if (!src || !sendable(src)) continue;
    const caption = knownAs(src) ?? SLOT_SUBJECT[key];
    if (!caption) continue;
    add(src, { id: slot.key, caption: { en: caption.en, ar: caption.ar }, page: PAGE_PATH[slot.page] });
  }
  return out;
}

const MAX_BYTES = 5 * 1024 * 1024;

/** WhatsApp fetches the file itself and fails silently later, so make sure first that it will accept it. */
export async function pictureReachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(5000) });
    const type = (res.headers.get("content-type") ?? "").split(";")[0].trim();
    return res.ok && (type === "image/jpeg" || type === "image/png") && Number(res.headers.get("content-length") ?? 0) <= MAX_BYTES;
  } catch {
    return false;
  }
}

/** Sent when none of the pictures went out; true also when one did and the answer got lost. */
export function picturesFallbackText(pictures: HotelPicture[], language: "en" | "ar", siteOrigin: string): string {
  const pages = new Set(pictures.map((p) => p.page));
  const page = pages.size === 1 ? pictures[0].page : "";
  const link = `${siteOrigin}/${language}${page ? `/${page}` : ""}`;
  return language === "ar" ? `إذا لم تصلكم الصور، يمكنكم مشاهدتها على موقعنا:\n${link}` : `If the pictures do not come through, you can see them on our website:\n${link}`;
}
