import { describe, expect, it } from "vitest";
import { GUIDES, GUIDE_SLUGS } from "../../../content/guides";
import { answerText, faqJsonLd, fillLine, parseGuide, parseInline, plainText } from "../parse";

const KNOWN = [
  "checkIn", "checkOut", "cancelHours", "childAge", "service", "tourism", "municipality", "vat", "bedMax", "bedPrice", "whatsapp", "phone", "email",
  "breakfastPrice", "breakfastTime", "lunchPrice", "lunchTime", "dinnerPrice", "dinnerTime", "transferPrice", "transferBoth", "transferGuests",
];
const values = Object.fromEntries(KNOWN.map((k) => [k, `<${k}>`]));

describe("parseGuide", () => {
  it("drops a line whose value is missing, and a question left with no answer", () => {
    expect(fillLine("Costs {price}", {})).toBeNull();
    const groups = parseGuide("## A?\nYes.\n- one {x}\n- two\n## B?\n{x}", {});
    expect(groups).toEqual([{ title: null, items: [{ question: "A?", blocks: [{ type: "p", text: "Yes." }, { type: "ul", items: ["two"] }] }] }]);
  });

  it("reads groups, steps and tables", () => {
    const groups = parseGuide("# G\n## Q?\n1. a\n2. b\n| h | i |\n| c | d |", {});
    expect(groups[0].title).toBe("G");
    expect(groups[0].items[0].blocks).toEqual([
      { type: "ol", items: ["a", "b"] },
      { type: "table", head: ["h", "i"], rows: [["c", "d"]] },
    ]);
    expect(answerText(groups[0].items[0].blocks)).toBe("a. b. c: i d");
  });

  it("reads bold and links, and gives search engines plain words", () => {
    expect(parseInline("**A:** see [B](/b) or [C](javascript:x)")).toEqual([
      { type: "bold", text: "A:" },
      { type: "text", text: " see " },
      { type: "link", text: "B", href: "/b" },
      { type: "text", text: " or [C](javascript:x)" },
    ]);
    expect(plainText("Call \u2066+968\u2069 **now**")).toBe("Call +968 now");
  });
});

describe("the traveller pages", () => {
  for (const slug of GUIDE_SLUGS) {
    const { en, ar } = GUIDES[slug].text;
    it(`${slug}: English and Arabic have the same shape and only known values`, () => {
      const shape = (body: string) => parseGuide(body, values).map((g) => g.items.map((i) => i.blocks.map((b) => (b.type === "p" ? "p" : b.type === "table" ? `t${b.rows.map((r) => r.length)}` : `${b.type}${b.items.length}`))));
      expect(shape(ar.body)).toEqual(shape(en.body));
      for (const text of [en, ar]) {
        const used = Array.from(text.body.matchAll(/\{(\w+)\}/g), (m) => m[1]);
        expect(used.filter((k) => !KNOWN.includes(k))).toEqual([]);
        const faq = JSON.stringify(faqJsonLd(parseGuide(text.body, values), "en"));
        expect(faq).not.toMatch(/\*\*|\]\(|\{\w+\}/);
        expect(text.metaTitle.length).toBeLessThanOrEqual(70);
        expect(text.metaDescription.length).toBeLessThanOrEqual(165);
      }
    });
  }
});
