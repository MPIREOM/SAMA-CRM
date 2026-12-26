// The uploaded file → rows of cells. Browser only (SheetJS, as on Import contacts).
import * as XLSX from "xlsx";
import type { Cell, Sheet } from "./report";

const two = (n: number) => String(n).padStart(2, "0");

/**
 * First sheet that has rows. A date cell becomes YYYY-MM-DD from its serial
 * number: going through a JS Date can slip a day with the computer's time zone.
 */
export async function readSheet(file: File): Promise<Sheet> {
  const buffer = await file.arrayBuffer();
  // raw: keep "05/01/2027" and "+968…" of a text file as they are written.
  const book = /\.csv$/i.test(file.name)
    ? XLSX.read(new TextDecoder("utf-8").decode(buffer), { type: "string", raw: true })
    : XLSX.read(buffer, { cellNF: true, raw: true });
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name];
    if (!sheet?.["!ref"]) continue;
    const range = XLSX.utils.decode_range(sheet["!ref"]);
    const rows: Sheet = [];
    for (let r = range.s.r; r <= range.e.r; r++) {
      const row: Cell[] = [];
      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
        if (cell?.t === "n" && typeof cell.v === "number" && cell.z && XLSX.SSF.is_date(String(cell.z))) {
          const d = XLSX.SSF.parse_date_code(cell.v);
          row.push(d ? `${d.y}-${two(d.m)}-${two(d.d)}` : null);
        } else {
          row.push(cell?.v instanceof Date ? null : (cell?.v ?? null));
        }
      }
      rows.push(row);
    }
    if (rows.some((row) => row.some((v) => v !== null && v !== ""))) return rows;
  }
  return [];
}
