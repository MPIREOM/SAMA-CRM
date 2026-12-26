// The groups page writes the visitor's request out as one message, which they
// send themselves on WhatsApp or by email. Nothing is saved on the site.
// Pure, so it is unit-tested; the words come from messages/*.json (groups.message.*).

export const GROUP_KINDS = ["tour", "company", "other"] as const;
export type GroupKind = (typeof GROUP_KINDS)[number];

export const GROUP_NEEDS = ["breakfast", "lunch", "dinner", "hall", "cars", "quotation"] as const;
export type GroupNeed = (typeof GROUP_NEEDS)[number];

export interface GroupRequest {
  kind: GroupKind;
  organisation: string;
  name: string;
  /** YYYY-MM-DD, or empty while the dates are open. */
  from: string;
  to: string;
  rooms: string;
  people: string;
  needs: GroupNeed[];
  notes: string;
}

export const EMPTY_GROUP_REQUEST: GroupRequest = { kind: "tour", organisation: "", name: "", from: "", to: "", rooms: "", people: "", needs: [], notes: "" };

export type GroupError = "name" | "size" | "dates";

/** A name, how many (rooms or people) and dates in the right order are enough for a quotation. */
export function groupRequestErrors(r: GroupRequest): GroupError[] {
  const errors: GroupError[] = [];
  if (!r.name.trim()) errors.push("name");
  if (!(Number(r.people) > 0) && !(Number(r.rooms) > 0)) errors.push("size");
  if (r.from && r.to && r.to < r.from) errors.push("dates");
  return errors;
}

/** One line per answer, in the page's language; empty answers are left out. */
export function groupRequestText(r: GroupRequest, say: (key: string, values?: Record<string, string>) => string, date: (iso: string) => string): string {
  const line = (key: string, value: string) => (value.trim() ? `${say(key)}: ${value.trim()}` : null);
  const dates = r.from && r.to && r.to !== r.from ? say("dateRange", { from: date(r.from), to: date(r.to) }) : r.from || r.to ? date(r.from || r.to) : say("datesOpen");
  return [
    say("hello"),
    "",
    line("kind", say(`kinds.${r.kind}`)),
    line("organisation", r.organisation),
    line("name", r.name),
    line("dates", dates),
    line("rooms", Number(r.rooms) > 0 ? r.rooms : ""),
    line("people", Number(r.people) > 0 ? r.people : ""),
    line("needs", r.needs.map((need) => say(`needNames.${need}`)).join(say("comma"))),
    line("notes", r.notes),
  ]
    .filter((l): l is string => l !== null)
    .join("\n");
}
