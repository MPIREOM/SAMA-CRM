import { describe, expect, it } from "vitest";
import { cleanName, columnChoices, findColumns, missingColumns, mobileOf, nameKey, parseDate, readGuests, type Sheet } from "../report";

// The layout of the hotel system's report, with made-up guests: headings that
// don't stand over their data, empty columns, and a printed-on line at the end.
const HEAD = ["Guest ID", "Guest Name", "Dept Date", "Firm Name", "Telephone 2", "Mobile 2", "Fax 2", "Email ID 2"];
const guest = (id: number, name: string, inn: string, room: string, nat: string, out: string, firm = "", phone: string | number = "", second = "") => [
  id, name, inn, room ? `  ${room}` : "", nat, "", "", "", "", out, firm, phone, "", second,
];
const report: Sheet = [
  HEAD,
  guest(200001, "MR SALIM AL TEST", "2026-12-26", "101", "OM", "2026-12-28", "", "+968-91234567"),
  guest(200002, " ANNA MUSTER", "2026-12-26", "102", "DE", "2026-12-27", "SAMPLE TOURS", "+968-90000001"),
  guest(200003, " PAUL MUSTER", "2026-12-26", "", "DE", "2026-12-27", "SAMPLE TOURS", "+968-90000001"),
  guest(200004, "MS SARA EXAMPLE", "2026-12-25", "231", "AE", "2026-12-29", "", "971 501234567"),
  guest(200005, " JOHN SAMPLE", "2026-12-24", "347", "", "2026-12-26", "", 92345678),
  guest(200006, " JOHN SAMPLE", "2026-12-27", "348", "GB", "2026-12-28"),
  ["", "Printed on ", 46382.5, "", 0.52, "Page 1 of 1"],
];

describe("findColumns", () => {
  it("goes by what is in a column, not by the heading over it", () => {
    expect(findColumns(report)).toEqual({ id: 0, name: 1, arrival: 2, departure: 9, room: 3, nationality: 4, company: 10, phones: [11] });
  });

  it("reads a report with one guest", () => {
    const c = findColumns([HEAD, report[1]]);
    expect(c).toMatchObject({ id: 0, name: 1, arrival: 2, departure: 9, room: 3, nationality: 4, phones: [11] });
  });

  it("uses the headings when a third date could be a stay as well", () => {
    const sheet: Sheet = [
      ["Sama Hotel"],
      ["Reg No", "Booked", "Guest", "Arrival", "Departure", "Mobile"],
      ["5001", "20/12/2026", "Salim Test", "26/12/2026", "28/12/2026", "91234567"],
      ["5002", "21/12/2026", "Anna Muster", "26/12/2026", "27/12/2026", ""],
    ];
    expect(findColumns(sheet)).toMatchObject({ id: 0, name: 2, arrival: 3, departure: 4, phones: [5] });
    const plain = sheet.map((r, i) => (i === 1 ? ["a", "b", "c", "d", "e", "f"] : r));
    expect(missingColumns(findColumns(plain))).toEqual(["arrival", "departure"]);
    expect(columnChoices(plain).map((c) => c.sample)).toEqual(["5001", "20/12/2026", "Salim Test", "26/12/2026", "28/12/2026", "91234567"]);
  });

  it("finds nothing in a sheet without stays", () => {
    expect(missingColumns(findColumns([["Name", "Phone"], ["Salim", "91234567"]]))).toEqual(["name", "arrival", "departure"]);
  });
});

describe("readGuests", () => {
  it("reads every guest row and leaves the headings and the last line out", () => {
    const guests = readGuests(report, findColumns(report));
    expect(guests).toHaveLength(6);
    expect(guests[0]).toEqual({
      key: "id:200001:2026-12-26",
      name: "Salim Al Test",
      checkIn: "2026-12-26",
      checkOut: "2026-12-28",
      room: "101",
      nationality: "OM",
      company: null,
      phone: "+96891234567",
    });
    expect(guests[2]).toMatchObject({ room: null, company: "SAMPLE TOURS" });
    expect(guests[3].phone).toBe("+971501234567");
    expect(guests[4].phone).toBe("+96892345678");
    expect(guests[5].phone).toBeNull();
  });

  it("gives stays without a number of their own a key that the next file repeats", () => {
    const sheet: Sheet = [
      ["Guest name", "Arrival", "Departure"],
      ["Salim Test", "26.12.2026", "27.12.2026"],
      ["MR SALIM TEST", "26.12.2026", "28.12.2026"],
    ];
    const c = findColumns(sheet);
    expect(readGuests(sheet, c).map((g) => g.key)).toEqual(["name:salim test:2026-12-26", "name:salim test:2026-12-26:2"]);
  });

  it("reads month-first dates when the sheet shows it writes them so", () => {
    const sheet: Sheet = [
      ["Guest name", "Arrival", "Departure"],
      ["Salim Test", "12/26/2026", "01/02/2027"],
    ];
    expect(readGuests(sheet, findColumns(sheet))[0]).toMatchObject({ checkIn: "2026-12-26", checkOut: "2027-01-02" });
  });
});

describe("parseDate", () => {
  it("reads the usual ways of writing a date, day first", () => {
    for (const s of ["2026-12-26", "2026-12-26 14:05:00", "26/12/2026", "26.12.26", "26-Dec-2026", "26 December 2026"]) expect(parseDate(s)).toBe("2026-12-26");
    expect(parseDate("05/01/2027")).toBe("2027-01-05");
    for (const s of ["", "101", "91234567", "2026-13-40", 46382.5, null]) expect(parseDate(s)).toBeNull();
  });
});

describe("mobileOf", () => {
  it("takes Omani mobiles with or without the code, and foreign numbers with one", () => {
    expect(mobileOf("91234567")).toBe("+96891234567");
    expect(mobileOf(91234567)).toBe("+96891234567");
    expect(mobileOf("+968 7123 4567")).toBe("+96871234567");
    expect(mobileOf("00968-91234567")).toBe("+96891234567");
    expect(mobileOf("٩١٢٣٤٥٦٧")).toBe("+96891234567");
    expect(mobileOf("+39-3331234567")).toBe("+393331234567");
    expect(mobileOf("971501234567")).toBe("+971501234567");
  });

  it("refuses what would reach nobody or a stranger", () => {
    // A landline, a number too short, an Indian number without its code, words.
    expect(mobileOf("9647701234567")).toBeNull(); // no + and not a code most guests come from
    for (const s of ["22501234", "+968-22501234", "+968-9123456", "9812345678", "0501234567", "x", "99", "00000000", "", null]) expect(mobileOf(s)).toBeNull();
  });
});

describe("names", () => {
  it("drops the title and the capitals", () => {
    expect(cleanName("MR  SALIM AL-HARTHY ")).toBe("Salim Al-Harthy");
    expect(cleanName("DR. O'NEIL TEST")).toBe("O'Neil Test");
    expect(cleanName("Anna von Muster")).toBe("Anna von Muster");
    expect(cleanName("سالم الاختبار")).toBe("سالم الاختبار");
    expect(cleanName("MR")).toBe("Mr");
    expect(nameKey("MR JOSÉ  MUSTER")).toBe(nameKey("jose muster"));
  });
});
