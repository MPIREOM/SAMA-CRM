import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_DEFAULTS, SITE_IMAGE_SLOTS } from "@/lib/bk/site-content";
import { SITE_LIBRARY } from "@/lib/bk/site-library";
import { buildPictures, pictureReachable, picturesFallbackText } from "../pictures";
import { parsePictureRecord, pictureRecord, stripPictureNotes } from "../picture-record";

const ORIGIN = "https://www.samahotel.net";
const STORAGE = "https://vsxesrhoovabgsmvodvh.supabase.co/storage/v1/object/public/bk-room-images";
const gallery = (slug: string, ...n: number[]) => n.map((i) => `/images/rooms/${slug}/${i}.jpg`);
const room = (slug: string, name_en: string, images: string[], bed_config_en = "1 king bed") => ({ slug, name_en, name_ar: `ع ${name_en}`, images, bed_config_en });
const BOTH = "2 bedrooms: 1 king bed + 2 twin beds";

// The galleries as they are on the live site (24 Dec 2026).
const LIVE = [
  room("deluxe-mountain-view", "Deluxe Mountain", gallery("deluxe-mountain-view", 1, 2, 3)),
  room("deluxe-city-view", "Deluxe City", [...gallery("deluxe-city-view", 2), `${STORAGE}/deluxe-city-view/1788935156531-20230808-160153722-iOS.jpg`]),
  room("family-deluxe", "Family Deluxe", gallery("family-deluxe", 1, 2, 3, 4, 5)),
  room("chalet", "Chalet", gallery("chalet", 1, 2, 3, 4, 5, 6)),
  room("sama-suite-city-view", "Suite City", gallery("sama-suite-city-view", 1, 2, 3, 4), BOTH),
  room("sama-suite-mountain-view", "Suite Mountain", gallery("sama-suite-mountain-view", 1, 2, 3, 4), BOTH),
];
const live = () => buildPictures(LIVE, SITE_DEFAULTS, ORIGIN);
const file = (url: string) => join(process.cwd(), "public", url.replace(ORIGIN, ""));

describe("buildPictures", () => {
  it("offers only files WhatsApp accepts, each under its own id and never the same photo twice", () => {
    const pictures = live();
    expect(new Set(pictures.map((p) => p.id)).size).toBe(pictures.length);
    const hashes = new Set<string>();
    const shipped = pictures.filter((p) => p.url.startsWith(ORIGIN));
    for (const p of shipped) {
      const path = file(p.url);
      expect(existsSync(path), p.url).toBe(true);
      expect(statSync(path).size).toBeLessThan(5 * 1024 * 1024);
      const bytes = readFileSync(path);
      expect(bytes.subarray(0, 3).toString("hex"), p.url).toBe("ffd8ff");
      hashes.add(createHash("md5").update(bytes).digest("hex"));
    }
    // The one repeat: the king bed that the City View Deluxe and suite share.
    const suiteBeds = shipped.filter((p) => /^sama-suite-.*(-bedroom|city-view-3)$/.test(p.id));
    expect(suiteBeds).toHaveLength(3);
    expect(hashes.size).toBe(shipped.length - suiteBeds.length);
  });

  it("names the room in every room picture and links its page", () => {
    const chalet = live().filter((p) => p.id.startsWith("chalet-"));
    expect(chalet).toHaveLength(6);
    expect(chalet[0]).toEqual({ id: "chalet-1", url: `${ORIGIN}/images/rooms/chalet/1.jpg`, caption: { en: "Chalet: king bed", ar: "ع Chalet: سرير كينغ" }, page: "rooms/chalet" });
    expect(live().find((p) => p.id === "deluxe-city-view-2")?.caption.en).toBe("Deluxe City: twin beds");
  });

  it("shows both bedrooms of each suite, and no other Deluxe photo as a suite", () => {
    const beds = live().filter((p) => p.id.startsWith("sama-suite") && p.caption.en.includes("bedroom"));
    expect(beds.map((p) => [p.id, p.caption.en, p.url.split("/").slice(-2).join("/")])).toEqual([
      ["sama-suite-city-view-3", "Suite City: the bedroom with the king bed", "sama-suite-city-view/3.jpg"],
      ["sama-suite-city-view-twin-bedroom", "Suite City: the bedroom with twin beds", "deluxe-city-view/1788935156531-20230808-160153722-iOS.jpg"],
      ["sama-suite-mountain-view-king-bedroom", "Suite Mountain: the bedroom with the king bed", "deluxe-mountain-view/2.jpg"],
      ["sama-suite-mountain-view-twin-bedroom", "Suite Mountain: the bedroom with twin beds", "deluxe-mountain-view/1.jpg"],
    ]);
    // Until the suite's record names both beds, only its own gallery counts.
    const before = buildPictures(LIVE.map((r) => ({ ...r, bed_config_en: "2 twin beds" })), SITE_DEFAULTS, ORIGIN);
    expect(before.some((p) => p.id.endsWith("-bedroom"))).toBe(false);
    const ids = live().map((p) => p.id);
    expect(ids).not.toContain("sama-suite-mountain-view-2");
    expect(ids).toContain("sama-suite-city-view-1");
  });

  it("has a description for every photo staff can pick from the library", () => {
    const slot = "contact_1"; // a slot about nothing in particular: only a described photo gets in
    for (const { group, src } of SITE_LIBRARY.filter((l) => l.group === "hotel")) {
      const p = buildPictures([], { ...SITE_DEFAULTS, images: Object.fromEntries(SITE_IMAGE_SLOTS.map((s) => [s.key, s.key === slot ? src : "/images/brand/logo.gif"])) }, ORIGIN);
      expect(p.map((x) => x.url), `${group} ${src}`).toEqual([`${ORIGIN}${src}`]);
    }
  });

  it("follows the website: replaced photos, hidden sections, no logos and no zipline stand-in", () => {
    const upload = `${STORAGE}/site/new.jpg`;
    const ids = (images: Record<string, string>, sections: Record<string, boolean> = {}) => buildPictures([], { ...SITE_DEFAULTS, images, sections }, ORIGIN);
    // A new upload goes by what its slot is about…
    expect(ids({ home_facility_pool: upload }).find((p) => p.id === "home_facility_pool")).toMatchObject({ url: upload, caption: { en: "The pool" } });
    // …and is left out where that says nothing, or where WhatsApp cannot show it.
    expect(ids({ home_hero: upload }).some((p) => p.id === "home_hero")).toBe(false);
    expect(ids({ home_facility_pool: `${STORAGE}/site/new.webp` }).some((p) => p.id === "home_facility_pool")).toBe(false);
    expect(ids({}, { facilities: false }).some((p) => p.id.startsWith("home_facility_"))).toBe(false);
    expect(ids({}).some((p) => /brand|og_image|apex/.test(p.id))).toBe(false);
    expect(ids({ home_facility_pool: "https://evil.example/storage/v1/object/public/x.jpg" }).some((p) => p.url.includes("evil"))).toBe(false);
  });
});

describe("pictureReachable", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (status: number, headers: Record<string, string>) => vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status, headers })));

  it("accepts JPEG and PNG up to 5 MB, and nothing else", async () => {
    answer(200, { "content-type": "image/jpeg", "content-length": "284076" });
    expect(await pictureReachable("u")).toBe(true);
    answer(200, { "content-type": "image/webp" });
    expect(await pictureReachable("u")).toBe(false);
    answer(200, { "content-type": "image/png", "content-length": "6000000" });
    expect(await pictureReachable("u")).toBe(false);
    answer(404, { "content-type": "image/jpeg" });
    expect(await pictureReachable("u")).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("down"))));
    expect(await pictureReachable("u")).toBe(false);
  });
});

describe("records and fallback", () => {
  it("reads back what it wrote, the error of a failed send included", () => {
    const body = pictureRecord("Chalet: king\nbed", "https://x/a.jpg");
    expect(parsePictureRecord(body)).toEqual({ caption: "Chalet: king bed", url: "https://x/a.jpg", note: "" });
    expect(parsePictureRecord(`${body}\n\n[error: down]`)?.note).toBe("[error: down]");
    expect(parsePictureRecord("[picture] no link")).toBeNull();
    expect(parsePictureRecord("[image]")).toBeNull();
    expect(parsePictureRecord(null)).toBeNull();
  });

  it("removes only lines that imitate a picture note", () => {
    expect(stripPictureNotes("Here you go.\n[picture sent: Chalet]\nAnything else?")).toBe("Here you go.\nAnything else?");
    expect(stripPictureNotes("A picture says it all")).toBe("A picture says it all");
  });

  it("links the page all pictures share, else the home page", () => {
    const p = live();
    const chalet = p.filter((x) => x.id.startsWith("chalet-")).slice(0, 2);
    expect(picturesFallbackText(chalet, "ar", ORIGIN)).toContain(`${ORIGIN}/ar/rooms/chalet`);
    expect(picturesFallbackText([chalet[0], p[0]], "en", ORIGIN)).toMatch(/\/en$/);
  });
});
