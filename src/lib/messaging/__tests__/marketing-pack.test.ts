import { appOrigin } from "@/lib/app-url";
import { describe, expect, it } from "vitest";
import { draftToComponents, validateDraft } from "../meta-template-model";
import { currentTemplateNames, MARKETING_PACK, MARKETING_PACK_NAMES, marketingPackDraft, marketingPackHeaderUrl } from "../templates/marketing-pack";

describe("marketing template pack", () => {
  it("has four templates, each in en + ar, with unique lowercase names", () => {
    expect(MARKETING_PACK).toHaveLength(4);
    expect(new Set(MARKETING_PACK_NAMES).size).toBe(4);
    for (const t of MARKETING_PACK) {
      expect(t.name).toMatch(/^[a-z0-9_]+$/);
      expect(t.variants.map((v) => v.language).sort()).toEqual(["ar", "en"]);
      expect(t.headerImage).toMatch(/^\/images\/marketing\/[a-z-]+\.jpg$/);
    }
  });

  it("every variant is a submittable draft once the media handle is known", () => {
    for (const t of MARKETING_PACK) {
      for (const v of t.variants) {
        const d = marketingPackDraft(t, v, "4::handle", `${appOrigin()}${t.headerImage}`);
        expect(validateDraft(d), `${t.name}/${v.language}`).toEqual([]);
        expect(d.category).toBe("MARKETING");
        expect(d.footer).toBe("");
        expect(v.body).not.toMatch(/\bSTOP\b|unsubscribe|إيقاف/i);
        expect(d.buttons).toEqual([{ type: "URL", text: v.buttonText, url: `${appOrigin()}/${v.language}` }]);
      }
    }
  });

  it("bodies start and end with text, carry no offer, and {{1}} is the first name", () => {
    for (const t of MARKETING_PACK) {
      for (const v of t.variants) {
        expect(v.body).not.toMatch(/^\s*\{\{\d+\}\}/);
        expect(v.body).not.toMatch(/\{\{\d+\}\}\s*$/);
        expect(v.body).not.toMatch(/SAMA10|%|٪|discount|خصم/i);
        expect(v.body).toContain("{{1}}");
        expect(v.examples[0]).toMatch(/Ahmed|أحمد/);
      }
    }
  });

  it("builds Meta components with an IMAGE header sample and one URL button, no footer", () => {
    const t = MARKETING_PACK[0];
    const c = draftToComponents(marketingPackDraft(t, t.variants[0], "4::abc", "https://x/img.jpg"));
    expect(c.map((x) => x.type)).toEqual(["HEADER", "BODY", "BUTTONS"]);
    expect(c[0]).toEqual({ type: "HEADER", format: "IMAGE", example: { header_handle: ["4::abc"] } });
    expect(c[1].example?.body_text).toEqual([["Ahmed"]]);
    expect(c[2].buttons).toEqual([{ type: "URL", text: "Book now", url: `${appOrigin()}/en` }]);
  });

  it("hotel_news takes the announcement as {{2}}", () => {
    const news = MARKETING_PACK.find((t) => t.name === "sama_hotel_news_v2")!;
    for (const v of news.variants) {
      expect(v.body).toContain("{{2}}");
      expect(v.examples).toHaveLength(2);
    }
  });

  it("offers a replaced version only until the new one is approved in the same languages", () => {
    const both = (name: string) => [{ name, language: "en" }, { name, language: "ar" }];
    const old = both("sama_welcome_back");
    expect(currentTemplateNames(old)).toEqual(["sama_welcome_back"]);
    expect(currentTemplateNames([...old, { name: "sama_welcome_back_v2", language: "en" }])).toEqual(["sama_welcome_back", "sama_welcome_back_v2"]);
    expect(currentTemplateNames([...old, ...both("sama_welcome_back_v2"), ...both("own_template")])).toEqual(["own_template", "sama_welcome_back_v2"]);
  });

  it("resolves the header photo URL on the deployment for the composer", () => {
    expect(marketingPackHeaderUrl("sama_escape_the_heat", "https://sama-crm.vercel.app/")).toBe("https://sama-crm.vercel.app/images/marketing/escape-the-heat.jpg");
    expect(marketingPackHeaderUrl("sama_escape_the_heat_v2", "https://sama-crm.vercel.app")).toBe("https://sama-crm.vercel.app/images/marketing/escape-the-heat.jpg");
    expect(marketingPackHeaderUrl("something_else", "https://sama-crm.vercel.app")).toBeNull();
  });
});
