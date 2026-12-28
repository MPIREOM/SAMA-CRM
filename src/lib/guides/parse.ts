// The traveller pages (/getting-here, /families, …) are written as plain text
// in src/content/guides, one block per line, and turned into blocks here:
//
//   # Heading        a group of questions
//   ## Question?     one question; everything below it is the answer
//   - item           bullet list        1. item   numbered list
//   | a | b |        table row, the first row holds the headings
//   anything else    a paragraph
//
// Inside a line: **bold**, [text](/page or https://…) and {value}. A line
// whose {value} is not known right now (an extra switched off on the staff
// site) is left out, so a page never shows a price that no longer applies.
//
// Pure: no server imports.

export type GuideValues = Partial<Record<string, string>>;

export type GuideBlock =
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "table"; head: string[]; rows: string[][] };

export interface GuideItem {
  question: string;
  blocks: GuideBlock[];
}

export interface GuideGroup {
  title: string | null;
  items: GuideItem[];
}

const PLACEHOLDER = /\{(\w+)\}/g;

/** The line with its values filled in, or null when one of them is missing. */
export function fillLine(line: string, values: GuideValues): string | null {
  let missing = false;
  const out = line.replace(PLACEHOLDER, (_, key: string) => {
    const value = values[key];
    if (value === undefined || value === "") missing = true;
    return value ?? "";
  });
  return missing ? null : out;
}

export function parseGuide(body: string, values: GuideValues): GuideGroup[] {
  const groups: GuideGroup[] = [];
  let item: GuideItem | null = null;
  const group = () => {
    if (groups.length === 0) groups.push({ title: null, items: [] });
    return groups[groups.length - 1];
  };

  for (const raw of body.split("\n")) {
    const line = fillLine(raw.trim(), values);
    if (!line) continue;
    if (line.startsWith("## ")) {
      item = { question: line.slice(3), blocks: [] };
      group().items.push(item);
      continue;
    }
    if (line.startsWith("# ")) {
      groups.push({ title: line.slice(2), items: [] });
      item = null;
      continue;
    }
    if (!item) continue;
    const last = item.blocks[item.blocks.length - 1];
    const bullet = line.startsWith("- ") ? line.slice(2) : null;
    const step = /^\d+\. /.test(line) ? line.replace(/^\d+\. /, "") : null;
    if (bullet !== null || step !== null) {
      const type = bullet !== null ? "ul" : "ol";
      const text = (bullet ?? step) as string;
      if (last && last.type === type) last.items.push(text);
      else item.blocks.push({ type, items: [text] });
    } else if (line.startsWith("|")) {
      const cells = line.split("|").slice(1, -1).map((c) => c.trim());
      if (last && last.type === "table") last.rows.push(cells);
      else item.blocks.push({ type: "table", head: cells, rows: [] });
    } else {
      item.blocks.push({ type: "p", text: line });
    }
  }
  // A question whose whole answer fell away has nothing to say.
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => i.blocks.length > 0) })).filter((g) => g.items.length > 0);
}

export type GuideInline = { type: "text"; text: string } | { type: "bold"; text: string } | { type: "link"; text: string; href: string };

const INLINE = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(((?:\/|https:\/\/|mailto:)[^)\s]*)\)/g;

export function parseInline(text: string): GuideInline[] {
  const out: GuideInline[] = [];
  let at = 0;
  for (const m of Array.from(text.matchAll(INLINE))) {
    const start = m.index ?? 0;
    if (start > at) out.push({ type: "text", text: text.slice(at, start) });
    if (m[1] !== undefined) out.push({ type: "bold", text: m[1] });
    else out.push({ type: "link", text: m[2], href: m[3] });
    at = start + m[0].length;
  }
  if (at < text.length) out.push({ type: "text", text: text.slice(at) });
  return out;
}

/** A line as search engines get it: no marks and no direction characters. */
export function plainText(text: string): string {
  return parseInline(text)
    .map((part) => part.text)
    .join("")
    .replace(/[\u2066-\u2069]/g, "");
}

export function answerText(blocks: GuideBlock[]): string {
  return blocks
    .map((b) => {
      if (b.type === "p") return plainText(b.text);
      if (b.type === "table") return b.rows.map((r) => r.map((cell, i) => (i === 0 ? `${plainText(cell)}:` : `${b.head[i]} ${plainText(cell)}`)).join(" ")).join(". ");
      return b.items.map((i) => plainText(i).replace(/[.]$/, "")).join(". ") + ".";
    })
    .join(" ");
}

/** schema.org FAQPage: the same questions and answers a visitor reads. */
export function faqJsonLd(groups: GuideGroup[], locale: string): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    inLanguage: locale,
    mainEntity: groups.flatMap((g) =>
      g.items.map((i) => ({
        "@type": "Question",
        name: plainText(i.question),
        acceptedAnswer: { "@type": "Answer", text: answerText(i.blocks) },
      }))
    ),
  };
}
