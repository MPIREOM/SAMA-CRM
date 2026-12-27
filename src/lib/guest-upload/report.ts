// Reads the front-desk system's report (a sheet as rows of cells) into guests.
//
// Its headings can't be trusted: in the sample the arrival date stands under
// "Dept Date" and the phone under no heading at all. So columns are found by
// what is in them, and a heading only decides between equals. Pure: used in the
// browser and in tests.

import { normalizePhone } from "@/lib/phone";

export type Cell = string | number | boolean | null | undefined;
export type Sheet = Cell[][];

export interface Columns {
  id: number | null;
  name: number | null;
  arrival: number | null;
  departure: number | null;
  room: number | null;
  nationality: number | null;
  company: number | null;
  phones: number[];
}

export interface ReportGuest {
  /** Finds the same stay in tomorrow's file. */
  key: string;
  name: string;
  checkIn: string;
  checkOut: string;
  room: string | null;
  nationality: string | null;
  company: string | null;
  phone: string | null;
}

const MAX_NIGHTS = 90;

export function text(v: Cell): string {
  return v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function iso(y: number, m: number, d: number): string | null {
  const year = y < 100 ? 2000 + y : y;
  const t = new Date(Date.UTC(year, m - 1, d));
  if (year < 1900 || year > 2200 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return t.toISOString().slice(0, 10);
}

/** YYYY-MM-DD of a cell that holds a date (a time after it is ignored); day first, as in Oman, unless told otherwise. */
export function parseDate(v: Cell, monthFirst = false): string | null {
  const s = text(v);
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?=$|[ T])/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?=$|[ T])/.exec(s);
  if (m) return monthFirst ? iso(+m[3], +m[1], +m[2]) : iso(+m[3], +m[2], +m[1]);
  m = /^(\d{1,2})[-/. ]([A-Za-z]{3,9})[-/. ,]+(\d{4}|\d{2})(?=$|[ T])/.exec(s);
  if (m) {
    const month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    return month < 0 ? null : iso(+m[3], month + 1, +m[1]);
  }
  return null;
}

/** "12/26/2026" somewhere in the sheet: it writes the month first. */
function writesMonthFirst(sheet: Sheet): boolean {
  let dayFirst = false;
  let monthFirst = false;
  for (const row of sheet)
    for (const v of row) {
      const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?=$|[ T])/.exec(text(v));
      if (!m) continue;
      if (+m[1] > 12) dayFirst = true;
      if (+m[2] > 12) monthFirst = true;
    }
  return monthFirst && !dayFirst;
}

function nightsOf(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
}

// ---------------------------------------------------------------------------
// Phones and names
// ---------------------------------------------------------------------------

// Not every code the phone pickers offer: with all of them nearly any long number would pass.
const COMMON_CODES = ["+968", "+966", "+971", "+965", "+974", "+973", "+20", "+91", "+92", "+880", "+63", "+44", "+49", "+33", "+1", "+7", "+86", "+90"];

/**
 * A mobile number WhatsApp can reach, or null. Stricter than normalizePhone: a
 * wrong guess of the country would send the message to a stranger, so a number
 * without its country code counts only when it is Omani or starts with the code
 * of a country most guests come from.
 */
export function mobileOf(v: Cell): string | null {
  const s = text(v).replace(/\.0$/, "");
  if (!s || !/^[\d٠-٩۰-۹+\s\-().]+$/.test(s)) return null;
  const phone = normalizePhone(s);
  if (!phone) return null;
  if (phone.startsWith("+968")) return /^\+968[79]\d{7}$/.test(phone) ? phone : null;
  if (phone.length < 10 || /^\+(\d)\1+$/.test(phone)) return null;
  const international = /^\s*(\+|00|٠٠|۰۰)/.test(s);
  if (!international && !(phone.length >= 12 && COMMON_CODES.some((c) => phone.startsWith(c)))) return null;
  return phone;
}

// \p{L} needs the "u" flag, which this project's compile target takes only from the constructor.
const FIRST_LETTERS = new RegExp("(^|[\\s\\-'’.])(\\p{L})", "gu");
const NOT_LETTERS = new RegExp("[^\\p{L}\\s]", "gu");
const WORD = new RegExp("\\p{L}{2,}", "u");
const TITLE = /^(mr|mrs|ms|miss|mstr|dr)\b[.\s]*/i;

/** "MR  SALIM AL-HARTHY" → "Salim Al-Harthy". Arabic names stay as they are. */
export function cleanName(v: Cell): string {
  const s = text(v).replace(TITLE, "").trim() || text(v);
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(FIRST_LETTERS, (_all, before: string, letter: string) => before + letter.toUpperCase());
}

/** Same person, whatever the case, title or accents: for counting names and for keys. */
export function nameKey(name: string): string {
  return cleanName(name)
    .normalize("NFD")
    .replace(/[\u0300-\u036f\u064b-\u0652]/g, "")
    .toLowerCase()
    .replace(NOT_LETTERS, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// Which column is what
// ---------------------------------------------------------------------------

const HEAD: Record<"id" | "name" | "arrival" | "departure" | "company" | "nationality", RegExp> = {
  id: /\b(guest|reg\w*|folio|res\w*|booking|conf\w*)\b.*\b(id|no|number|#)\b|رقم (الحجز|النزيل|الضيف)/i,
  name: /name|guest$|الاسم|اسم/i,
  arrival: /arriv|check.?in|وصول|دخول/i,
  departure: /dep|check.?out|مغادر|خروج/i,
  company: /firm|company|agent|agency|source|channel|شركة|وكيل|مصدر/i,
  nationality: /nation|country|الجنسية/i,
};

/** Guest rows are the ones with an arrival and a departure: two dates. Titles, headings and "Printed on" lines have none or one. */
function guestRows(sheet: Sheet, monthFirst: boolean): { rows: Sheet; head: string[] } {
  const isGuest = (row: Cell[]) => row.filter((v) => parseDate(v, monthFirst)).length >= 2;
  const first = sheet.findIndex(isGuest);
  if (first < 0) return { rows: [], head: [] };
  const above = sheet.slice(0, first).reverse().find((row) => row.filter((v) => text(v)).length >= 3) ?? [];
  return { rows: sheet.filter(isGuest), head: above.map(text) };
}

/** Room numbers as the front-desk system writes them; the staff site numbers some rooms differently. */
const FRONT_DESK_ROOMS = [
  [101, 130],
  [231, 246],
  [347, 360],
].flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i)));

export function findColumns(sheet: Sheet, hotelRooms: string[] = []): Columns {
  const monthFirst = writesMonthFirst(sheet);
  const { rows, head } = guestRows(sheet, monthFirst);
  const none: Columns = { id: null, name: null, arrival: null, departure: null, room: null, nationality: null, company: null, phones: [] };
  if (rows.length === 0) return none;

  const all = Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, i) => i);
  const used = new Set<number>();
  const filled = (c: number) => rows.map((r) => text(r[c])).filter(Boolean);
  /** Share of the filled cells that pass; 0 for an empty column. */
  const share = (c: number, test: (s: string) => boolean) => {
    const cells = filled(c);
    return cells.length ? cells.filter(test).length / cells.length : 0;
  };
  const free = () => all.filter((c) => !used.has(c));
  const take = (c: number | null | undefined): number | null => {
    if (c === null || c === undefined) return null;
    used.add(c);
    return c;
  };
  const headed = (cols: number[], what: keyof typeof HEAD) => cols.find((c) => HEAD[what].test(head[c] ?? ""));

  // Arrival and departure: the pair that reads as a stay in (nearly) every row.
  const dates = all.filter((c) => rows.filter((r) => parseDate(r[c], monthFirst)).length >= rows.length * 0.9);
  const pairs = dates.flatMap((a) =>
    dates
      .filter((b) => b !== a)
      .map((b) => ({ a, b }))
      .filter(({ a: x, b: y }) => {
        const stays = rows.flatMap((r) => {
          const from = parseDate(r[x], monthFirst);
          const to = parseDate(r[y], monthFirst);
          return from && to ? [nightsOf(from, to)] : [];
        });
        return stays.length > 0 && stays.filter((n) => n >= 0 && n <= MAX_NIGHTS).length >= stays.length * 0.95;
      })
  );
  // Two pairs that mirror each other: nobody in the file stays a night, and arrival stands first as usual.
  const mirrored = pairs.length === 2 && pairs[0].a === pairs[1].b;
  const pair = pairs.length === 1 || mirrored ? pairs[0] : pairs.find(({ a, b }) => HEAD.arrival.test(head[a] ?? "") && HEAD.departure.test(head[b] ?? ""));
  dates.forEach((c) => used.add(c));

  const rooms = new Set([...FRONT_DESK_ROOMS, ...hotelRooms]);
  const room = take(free().find((c) => share(c, (s) => rooms.has(s.replace(/\.0$/, ""))) >= 0.8));

  const numbered = free().filter((c) => {
    const cells = filled(c);
    return cells.length === rows.length && new Set(cells).size === cells.length && cells.every((s) => /^\d{3,}(\.0)?$/.test(s) && !mobileOf(s));
  });
  const id = take(headed(numbered, "id") ?? numbered[0]);

  // Most cells look like a phone number; which of them WhatsApp can reach is decided cell by cell.
  const phones = free().filter((c) => share(c, (s) => /^\+?[\d\s\-().]+$/.test(s) && /^\d{7,15}$/.test(s.replace(/\.0$|\D/g, ""))) >= 0.5);
  phones.forEach((c) => used.add(c));

  const code = free().filter((c) => share(c, (s) => /^[A-Z]{2,3}$/.test(s)) >= 0.8);
  const nationality = take(headed(code, "nationality") ?? code[0]);

  const words = free().filter((c) => share(c, (s) => WORD.test(s)) >= 0.8);
  const everywhere = words.filter((c) => filled(c).length >= rows.length * 0.9);
  const most = [...everywhere].sort((a, b) => new Set(filled(b)).size - new Set(filled(a)).size);
  const name = take(headed(everywhere, "name") ?? most[0]);

  const left = words.filter((c) => c !== name);
  const company = take(headed(left, "company") ?? (left.length === 1 ? left[0] : null));

  return { id, name, arrival: pair?.a ?? null, departure: pair?.b ?? null, room, nationality, company, phones };
}

/** The three the upload can't do without. */
export function missingColumns(c: Columns): ("name" | "arrival" | "departure")[] {
  return (["name", "arrival", "departure"] as const).filter((k) => c[k] === null);
}

export interface ColumnChoice {
  index: number;
  /** The heading, or the column's letter. */
  label: string;
  sample: string;
}

/** For the desk to point out a column by hand. */
export function columnChoices(sheet: Sheet): ColumnChoice[] {
  const { rows, head } = guestRows(sheet, writesMonthFirst(sheet));
  const width = Math.max(0, ...rows.map((r) => r.length));
  return Array.from({ length: width }, (_, index) => ({
    index,
    label: head[index] || String.fromCharCode(65 + (index % 26)),
    sample: rows.map((r) => text(r[index])).find(Boolean) ?? "",
  })).filter((c) => c.sample);
}

export function readGuests(sheet: Sheet, columns: Columns): ReportGuest[] {
  if (missingColumns(columns).length > 0) return [];
  const monthFirst = writesMonthFirst(sheet);
  const { rows } = guestRows(sheet, monthFirst);
  const at = (row: Cell[], c: number | null) => (c === null ? "" : text(row[c]));
  const seen = new Map<string, number>();
  return rows.flatMap((row) => {
    const name = cleanName(row[columns.name!]);
    const checkIn = parseDate(row[columns.arrival!], monthFirst);
    const checkOut = parseDate(row[columns.departure!], monthFirst);
    if (!nameKey(name) || !checkIn || !checkOut || checkOut < checkIn) return [];
    const id = at(row, columns.id).replace(/\.0$/, "");
    // Without a number of its own, a stay is "the second Salim Al Harthy arriving that day".
    const base = id ? `id:${id}:${checkIn}` : `name:${nameKey(name)}:${checkIn}`;
    const nth = (seen.get(base) ?? 0) + 1;
    seen.set(base, nth);
    return [
      {
        key: nth === 1 ? base : `${base}:${nth}`,
        name: name.slice(0, 120),
        checkIn,
        checkOut,
        room: at(row, columns.room).replace(/\.0$/, "") || null,
        nationality: at(row, columns.nationality) || null,
        company: at(row, columns.company).slice(0, 120) || null,
        phone: columns.phones.map((c) => mobileOf(row[c])).find(Boolean) ?? null,
      },
    ];
  });
}
