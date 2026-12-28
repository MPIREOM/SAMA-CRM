"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileSpreadsheet, Pencil, Trash2, UploadCloud } from "lucide-react";
import { useLang } from "@/components/providers/lang-provider";
import { COMMON, type Lang, type Localized, type Strings } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { addDays } from "@/lib/booking-engine/pricing";
import { computeSendAt, DEFAULT_SCHEDULE } from "@/lib/booking-engine/dates";
import { guestLanguage, hasLeft, sharedNumbers } from "@/lib/guest-upload/plan";
import {
  columnChoices,
  findColumns,
  missingColumns,
  mobileOf,
  readGuests,
  type Columns,
  type ReportGuest,
  type Sheet,
} from "@/lib/guest-upload/report";
import type { SavedStay } from "@/lib/bk/guest-stays";
import type { OffersResult, UploadCheck, UploadResult } from "@/app/(crm)/(app)/guest-upload/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { InlineAlert } from "../load-error";
import { fmtDate, fmtDateShort, type ActionResult } from "../shared";
import { OFFERS, offersStatement, OffersBox, OffersToolbar, useOffersTicks } from "./offers";

const COMMA = { en: ",", ar: "،" } as const;

const STR = {
  title: { en: "Upload guests", ar: "رفع الضيوف" },
  subtitle: {
    en: "Once a day, after the last check-out: choose the front-desk report, look over the guests who left, save.",
    ar: "مرة كل يوم بعد آخر مغادرة: اختاروا تقرير نظام الاستقبال، راجعوا الضيوف المغادرين، ثم احفظوا.",
  },
  drop: { en: "Choose the report, or drop it here", ar: "اختاروا ملف التقرير، أو أفلتوه هنا" },
  dropHint: {
    en: "Excel (.xls, .xlsx) or .csv. Guests who checked out in the last 7 days are saved.",
    ar: "ملف Excel ‏(‎.xls أو ‎.xlsx) أو ‎.csv. يُحفظ من غادر خلال آخر 7 أيام.",
  },
  badType: { en: "This is not an Excel or CSV file. Export the report as Excel and try again.", ar: "هذا ليس ملف Excel أو CSV. صدّروا التقرير بصيغة Excel وحاولوا مرة أخرى." },
  unreadable: { en: "This file could not be read. Export it again and retry.", ar: "تعذّرت قراءة الملف. صدّروه مرة أخرى وأعيدوا المحاولة." },
  noGuests: { en: "No guests with an arrival and a departure date were found in this file.", ar: "لم نجد في الملف ضيوفاً لهم تاريخ وصول وتاريخ مغادرة." },
  noneLeft: { en: "No guest in this file checked out in the last 7 days", ar: "لا يوجد في الملف ضيوف غادروا خلال آخر 7 أيام" },
  covers: { en: "Check-outs in it", ar: "المغادرة فيه" },
  another: { en: "Choose another file", ar: "اختيار ملف آخر" },
  left: { en: "Checked out", ar: "غادروا" },
  willGet: { en: "Get a thank-you", ar: "تصلهم رسالة الشكر" },
  need: { en: "Need a number", ar: "ينقصهم رقم" },
  onWebsite: { en: "On the website already", ar: "محجوزون عبر الموقع" },
  staying: { en: "Not checked out yet, left out", ar: "لم يغادروا بعد، لم يُحفظوا" },
  older: { en: "Left more than 7 days ago, left out", ar: "غادروا قبل أكثر من 7 أيام، لم يُحفظوا" },
  takenOff: { en: "Taken off earlier", ar: "أُزيلوا سابقاً" },
  save: { en: "Save guests", ar: "حفظ الضيوف" },
  guest: { en: "Guest", ar: "الضيف" },
  room: { en: "Room", ar: "الغرفة" },
  arrives: { en: "Check-in", ar: "الوصول" },
  leaves: { en: "Check-out", ar: "المغادرة" },
  number: { en: "WhatsApp number", ar: "رقم الواتساب" },
  language: { en: "Message language", ar: "لغة الرسالة" },
  message: { en: "Message", ar: "الرسالة" },
  thanksOn: { en: "Thank-you", ar: "رسالة الشكر" },
  tooLate: { en: "No message, its time has passed", ar: "بلا رسالة، فات وقتها" },
  sameNumber: { en: "One message for this number", ar: "رسالة واحدة لهذا الرقم" },
  noNumber: { en: "No mobile number", ar: "بلا رقم جوال" },
  companyNumber: { en: "Company number, type the guest's own", ar: "رقم شركة، اكتبوا رقم الضيف نفسه" },
  checkNumber: { en: "Check the number", ar: "تأكدوا من الرقم" },
  checkNumbers: { en: "Correct the numbers marked in red, or clear them.", ar: "صحّحوا الأرقام المعلّمة بالأحمر أو امسحوها." },
  websiteRow: { en: "Booked on the website", ar: "محجوز عبر الموقع" },
  notSaved: { en: "Will not be saved", ar: "لن يُحفظ" },
  savedBefore: { en: "Saved already", ar: "محفوظ مسبقاً" },
  include: { en: "Save this guest", ar: "حفظ هذا الضيف" },
  websiteOnly: {
    en: "Also checked out, booked on the website. If one of them is in the list under another spelling, untick them there:",
    ar: "غادروا أيضاً وكانوا قد حجزوا عبر الموقع. إن ظهر أحدهم في القائمة بكتابة مختلفة فألغوا تحديده:",
  },
  done: { en: "Saved", ar: "تم الحفظ" },
  added: { en: "new", ar: "جديد" },
  updated: { en: "updated", ar: "محدّث" },
  columnsTitle: { en: "Which column is which?", ar: "ما محتوى كل عمود؟" },
  columnsHint: { en: "This report looks different. Point out the columns once and the list appears.", ar: "يبدو هذا التقرير مختلفاً. حدّدوا الأعمدة لتظهر القائمة." },
  columnsWrong: { en: "Columns look wrong?", ar: "الأعمدة غير صحيحة؟" },
  showList: { en: "Show the list", ar: "عرض القائمة" },
  notInFile: { en: "Not in the file", ar: "غير موجود في الملف" },
  saved: { en: "Saved guests", ar: "الضيوف المحفوظون" },
  find: { en: "Find a name or number", ar: "ابحثوا باسم أو رقم" },
  period: { en: "Checked out", ar: "المغادرة" },
  lastDays: { en: "Last 7 days", ar: "آخر 7 أيام" },
  noneFound: { en: "No saved guest here", ar: "لا يوجد ضيف محفوظ هنا" },
  noneFoundHint: { en: "Choose another month, or change the search.", ar: "اختاروا شهراً آخر أو غيّروا البحث." },
  empty: { en: "No guests saved yet", ar: "لا يوجد ضيوف محفوظون بعد" },
  emptyHint: { en: "They appear here after the first upload.", ar: "سيظهرون هنا بعد أول رفع." },
  editTitle: { en: "Change this guest", ar: "تعديل بيانات الضيف" },
  remove: { en: "Take this guest off the list? They get no message, and the next upload does not bring them back.", ar: "إزالة هذا الضيف من القائمة؟ لن تصله رسالة، ولن يعيده الرفع القادم." },
  sent: { en: "Thank-you sent", ar: "أُرسلت رسالة الشكر" },
  failed: { en: "Thank-you not delivered", ar: "لم تُرسل رسالة الشكر" },
  skipBooking: { en: "Gets the website booking's message", ar: "تصله رسالة حجز الموقع" },
  skipRecent: { en: "Had one in the last 30 days", ar: "وصلته رسالة خلال آخر 30 يوماً" },
  skipOther: { en: "Not sent", ar: "لم تُرسل" },
} satisfies Strings;

export interface GuestUploadActions {
  check: (input: unknown) => Promise<ActionResult<UploadCheck>>;
  save: (input: unknown) => Promise<ActionResult<UploadResult>>;
  update: (input: unknown) => Promise<ActionResult>;
  remove: (input: unknown) => Promise<ActionResult>;
  offers: (input: unknown) => Promise<ActionResult<OffersResult>>;
}

interface ThankYouSchedule {
  post_stay_days_after: number;
  /** HH:MM in Muscat. */
  post_stay_time: string;
}

const thankYouAt = (checkOut: string, schedule: ThankYouSchedule) => computeSendAt("post_stay", checkOut, checkOut, { ...DEFAULT_SCHEDULE, ...schedule });

interface Props {
  today: string;
  hotelRooms: string[];
  stays: SavedStay[];
  /** Months with saved guests, newest first; `month` = the one shown, null = the last days. */
  months: string[];
  month: string | null;
  /** When the thank-you goes out after a check-out. */
  schedule: ThankYouSchedule;
  actions: GuestUploadActions;
}

/** One guest of the list, as the desk sees and changes it. */
interface Row extends ReportGuest {
  include: boolean;
  /** What is in the number box. */
  number: string;
  edited: boolean;
  /** The report's number belongs to a company. */
  shared: boolean;
  lang: Lang;
  saved: boolean;
  /** Left so long ago that the thank-you's time has passed: saved, never thanked late. */
  late: boolean;
  website: { ref: string; name: string } | null;
  /** Ticked by the desk here: the guest told them they want offers. */
  wantsOffers: boolean;
}

interface Review {
  file: string;
  rows: Row[];
  staying: number;
  older: number;
  takenOff: number;
  websiteOnly: UploadCheck["websiteOnly"];
  /** Answers about offers that numbers have already. */
  offers: UploadCheck["offers"];
}

export function GuestUploadView({ today, hotelRooms, stays, months, month, schedule, actions }: Props) {
  const { lang } = useLang();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<UploadResult | null>(null);
  const [sheet, setSheet] = useState<{ file: string; rows: Sheet; columns: Columns } | null>(null);
  const [asking, setAsking] = useState(false);
  const [review, setReview] = useState<Review | null>(null);

  function reset() {
    setError(null);
    setSheet(null);
    setAsking(false);
    setReview(null);
  }

  async function choose(file: File) {
    reset();
    setDone(null);
    if (!/\.(xls|xlsx|csv)$/i.test(file.name)) return setError(STR.badType[lang]);
    setBusy("read");
    try {
      // The spreadsheet reader is large; it loads when a file is chosen.
      const { readSheet } = await import("@/lib/guest-upload/read-file");
      const rows = await readSheet(file);
      const columns = findColumns(rows, hotelRooms);
      setSheet({ file: file.name, rows, columns });
      if (columnChoices(rows).length === 0) setError(STR.noGuests[lang]);
      else if (missingColumns(columns).length > 0) setAsking(true);
      else await prepare(file.name, rows, columns);
    } catch {
      setError(STR.unreadable[lang]);
    } finally {
      setBusy(null);
    }
  }

  async function prepare(file: string, rows: Sheet, columns: Columns) {
    const all = readGuests(rows, columns);
    if (all.length === 0) return setError(STR.noGuests[lang]);
    // The front-desk system lists a guest once they have checked out.
    const left = all.filter((g) => hasLeft(g.checkOut, today));
    if (left.length === 0) {
      const days = all.map((g) => g.checkOut).sort();
      return setError(`${STR.noneLeft[lang]}. ${STR.covers[lang]}: ${fmtDate(days[0], lang)} – ${fmtDate(days[days.length - 1], lang)}.`);
    }
    const r = await actions.check({ guests: left.map(({ key, name, checkIn, checkOut, phone }) => ({ key, name, checkIn, checkOut, phone })) });
    if (!r.ok) return setError(r.error);
    if (r.data.today !== today) return setError("not_today");
    const shared = sharedNumbers(all.flatMap((g) => (g.phone ? [{ phone: g.phone, name: g.name, checkIn: g.checkIn }] : [])));
    r.data.shared.forEach((n) => shared.add(n));
    const removed = new Set(r.data.removed);
    setAsking(false);
    setReview({
      file,
      staying: all.filter((g) => g.checkOut > today).length,
      older: all.filter((g) => g.checkOut <= today && !hasLeft(g.checkOut, today)).length,
      takenOff: left.filter((g) => removed.has(g.key)).length,
      websiteOnly: r.data.websiteOnly,
      offers: r.data.offers,
      rows: left
        .filter((g) => !removed.has(g.key))
        .map((g) => {
          const isShared = Boolean(g.phone && shared.has(g.phone));
          const own = isShared ? null : g.phone;
          const number = r.data.saved[g.key] ?? own ?? "";
          const website = r.data.website[g.key] ?? null;
          return { ...g, include: !website, number, edited: false, shared: isShared, lang: guestLanguage({ ...g, phone: own }), saved: g.key in r.data.saved, late: thankYouAt(g.checkOut, schedule).getTime() <= Date.now(), website, wantsOffers: false };
        })
        .sort((a, b) => b.checkOut.localeCompare(a.checkOut) || Number(!a.room) - Number(!b.room) || (a.room ?? "").localeCompare(b.room ?? "", "en", { numeric: true }) || a.name.localeCompare(b.name)),
    });
  }

  function patch(key: string, change: Partial<Row>) {
    setError(null);
    setReview((v) => v && { ...v, rows: v.rows.map((r) => (r.key === key ? { ...r, ...change } : r)) });
  }

  /** One number is one contact: its rooms are ticked together. */
  function tickOffers(keys: string[], on: boolean) {
    setError(null);
    setReview((v) => {
      if (!v) return v;
      const picked = new Set(keys);
      const numbers = new Set(v.rows.filter((r) => picked.has(r.key)).map((r) => mobileOf(r.number)));
      return { ...v, rows: v.rows.map((r) => (picked.has(r.key) || (r.include && r.number.trim() && numbers.has(mobileOf(r.number))) ? { ...r, wantsOffers: on } : r)) };
    });
  }

  async function save() {
    if (!review) return;
    const chosen = review.rows.filter((r) => r.include);
    if (chosen.some((r) => r.number.trim() && !mobileOf(r.number))) return setError(STR.checkNumbers[lang]);
    setBusy("save");
    setError(null);
    const r = await actions.save({
      guests: chosen.map((g) => ({
        key: g.key,
        name: g.name,
        checkIn: g.checkIn,
        checkOut: g.checkOut,
        room: g.room,
        nationality: g.nationality,
        company: g.company,
        lang: g.lang,
        phone: mobileOf(g.number),
        phoneByDesk: g.edited,
        filePhone: g.phone,
        wantsOffers: canTickOffers(g, review.offers) && g.wantsOffers,
      })),
    });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    reset();
    setDone(r.data);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <PageHeader title={STR.title[lang]} subtitle={STR.subtitle[lang]} />
      {!review && <InlineAlert kind="error" message={error} />}
      {done && (
        <InlineAlert
          kind="success"
          message={`${STR.done[lang]}: ${[
            `${done.added} ${STR.added[lang]}`,
            ...(done.updated ? [`${done.updated} ${STR.updated[lang]}`] : []),
            ...(done.offers?.changed ? [`${done.offers.changed} ${OFFERS.recorded[lang]}`] : []),
            ...(done.offers?.refused ? [`${OFFERS.refused[lang]}: ${done.offers.refused}`] : []),
          ].join(lang === "ar" ? "، " : ", ")}`}
        />
      )}
      {done && !done.offers && <InlineAlert kind="error" message={OFFERS.notRecorded[lang]} />}

      <input
        ref={input}
        type="file"
        accept=".xls,.xlsx,.csv"
        className="hidden"
        aria-label={STR.drop[lang]}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void choose(file);
          e.target.value = "";
        }}
      />
      {!review && !asking && (
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void choose(file);
          }}
          className={cn(
            "flex w-full flex-col items-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors",
            over ? "border-gold-500 bg-gold-50" : "border-maroon-200 bg-white hover:border-gold-400 hover:bg-gold-50/50"
          )}
        >
          <span className="rounded-full bg-maroon-100 p-3 text-maroon-500">
            <UploadCloud className={cn("h-7 w-7", busy === "read" && "animate-pulse")} />
          </span>
          <span className="text-base font-bold text-maroon-800">{busy === "read" ? COMMON.loading[lang] : STR.drop[lang]}</span>
          <span className="text-sm text-maroon-500">{STR.dropHint[lang]}</span>
        </button>
      )}

      {asking && sheet && (
        <ColumnPicker
          sheet={sheet.rows}
          columns={sheet.columns}
          onCancel={reset}
          onPick={async (columns) => {
            setError(null);
            setReview(null);
            setSheet({ ...sheet, columns });
            await prepare(sheet.file, sheet.rows, columns);
          }}
        />
      )}

      {review && !asking && (
        <ReviewCard
          review={review}
          schedule={schedule}
          saving={busy === "save"}
          error={error}
          onPatch={patch}
          onOffers={tickOffers}
          onSave={save}
          onCancel={reset}
          onColumns={() => setAsking(true)}
        />
      )}

      <SavedGuests key={month ?? "last"} stays={stays} months={months} month={month} schedule={schedule} actions={actions} />
    </div>
  );
}

// ---------------------------------------------------------------------------

/** A guest who will be saved with a number of their own and has not answered yet. */
function canTickOffers(r: Row, offers: UploadCheck["offers"]): boolean {
  const n = r.include ? mobileOf(r.number) : null;
  return n !== null && offers[n] === undefined;
}

function ReviewCard({
  review,
  schedule,
  saving,
  error,
  onPatch,
  onOffers,
  onSave,
  onCancel,
  onColumns,
}: {
  review: Review;
  schedule: ThankYouSchedule;
  saving: boolean;
  /** Shown beside Save: with a full house the top of the page is out of sight. */
  error: string | null;
  onPatch: (key: string, change: Partial<Row>) => void;
  onOffers: (keys: string[], on: boolean) => void;
  onSave: () => void;
  onCancel: () => void;
  onColumns: () => void;
}) {
  const { lang } = useLang();
  const { rows } = review;
  /** Of several rooms on one number, the last to leave carries the thank-you. */
  const speakers = useMemo(() => {
    const last = new Map<string, Row>();
    for (const r of rows) {
      const n = r.include ? mobileOf(r.number) : null;
      if (n && (!last.has(n) || r.checkOut > last.get(n)!.checkOut)) last.set(n, r);
    }
    return new Set(Array.from(last.values()).filter((r) => !r.late).map((r) => r.key));
  }, [rows]);

  const tickable = rows.filter((r) => canTickOffers(r, review.offers));
  const ticks = useOffersTicks(
    tickable.map((r) => r.key),
    onOffers
  );
  const wanting = countGuests(tickable.filter((r) => r.wantsOffers).map((r) => r.name));

  const chosen = rows.filter((r) => r.include);
  // Latest check-out first in the list: first and last row are the ends of the period.
  const days = Array.from(new Set(rows.length > 0 ? [rows[rows.length - 1].checkOut, rows[0].checkOut] : []));
  const counts: [Localized, number, "green" | "gold" | "gray" | "maroon"][] = [
    [STR.left, rows.length, "maroon"],
    [STR.willGet, speakers.size, "green"],
    [STR.need, chosen.filter((r) => !r.late && !mobileOf(r.number)).length, "gold"],
    [STR.onWebsite, rows.filter((r) => r.website).length, "gray"],
    [STR.takenOff, review.takenOff, "gray"],
    [STR.staying, review.staying, "gray"],
    [STR.older, review.older, "gray"],
  ];

  return (
    <Card className="overflow-hidden">
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>
            {`${STR.left[lang]}${COMMA[lang]} ${days.map((d) => fmtDateShort(d, lang)).join(" – ")}`}
          </CardTitle>
          <span className="inline-flex items-center gap-1.5 text-xs text-maroon-500">
            <FileSpreadsheet className="h-4 w-4 text-gold-600" />
            <bdi>{review.file}</bdi>
            <button type="button" className="ms-2 font-semibold text-maroon-700 underline" onClick={onColumns}>
              {STR.columnsWrong[lang]}
            </button>
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {counts
            .filter(([, n], i) => n > 0 || i < 3)
            .map(([label, n, variant]) => (
              <Badge key={label.en} variant={variant}>
                {label[lang]}: {n}
              </Badge>
            ))}
        </div>
        {review.websiteOnly.length > 0 && (
          <p className="text-sm text-maroon-700">
            {STR.websiteOnly[lang]}{" "}
            <span className="font-semibold">{review.websiteOnly.map((w) => w.name).join(lang === "ar" ? "، " : ", ")}</span>
          </p>
        )}
        <OffersToolbar ticks={ticks} disabled={saving} allTicked={tickable.length > 0 && tickable.every((r) => r.wantsOffers)} />
      </CardHeader>
      <Table>
        <THead>
          <tr>
            <TH className="w-10" aria-label={STR.include[lang]} />
            <TH>{STR.guest[lang]}</TH>
            <TH>{STR.room[lang]}</TH>
            <TH>{STR.leaves[lang]}</TH>
            <TH>{STR.number[lang]}</TH>
            <TH>{OFFERS.column[lang]}</TH>
            <TH>{STR.message[lang]}</TH>
          </tr>
        </THead>
        <TBody>
          {rows.map((r) => {
            const bad = Boolean(r.number.trim()) && !mobileOf(r.number);
            return (
              <TR key={r.key} className={cn(!r.include && "bg-maroon-50/50")}>
                <TD>
                  <input
                    type="checkbox"
                    checked={r.include}
                    onChange={(e) => onPatch(r.key, { include: e.target.checked })}
                    className="h-4 w-4 accent-maroon-800"
                    aria-label={`${STR.include[lang]}: ${r.name}`}
                  />
                </TD>
                <TD>
                  <p className="font-semibold text-maroon-900">
                    <bdi>{r.name}</bdi>
                  </p>
                  {(r.nationality || r.company) && <p className="text-xs text-maroon-500">{[r.nationality, r.company].filter(Boolean).join(" · ")}</p>}
                </TD>
                <TD>{r.room ?? "—"}</TD>
                <TD className="whitespace-nowrap">{fmtDateShort(r.checkOut, lang)}</TD>
                <TD>
                  <div className="flex min-w-[15rem] items-center gap-2">
                    <Input
                      dir="ltr"
                      type="tel"
                      inputMode="tel"
                      value={r.number}
                      disabled={!r.include}
                      placeholder="+968"
                      aria-label={`${STR.number[lang]}: ${r.name}`}
                      aria-invalid={bad}
                      onChange={(e) => {
                        const number = e.target.value;
                        onPatch(r.key, { number, edited: true, ...(r.nationality ? {} : { lang: guestLanguage({ ...r, phone: mobileOf(number) }) }) });
                      }}
                      className={cn("h-9 w-44", bad && "border-crimson-500 focus:border-crimson-500 focus:ring-crimson-200")}
                    />
                    <Select
                      value={r.lang}
                      disabled={!r.include || !mobileOf(r.number)}
                      aria-label={`${STR.language[lang]}: ${r.name}`}
                      onChange={(e) => onPatch(r.key, { lang: e.target.value === "ar" ? "ar" : "en" })}
                      className="h-9 w-24 px-2"
                    >
                      <option value="en">English</option>
                      <option value="ar">العربية</option>
                    </Select>
                  </div>
                </TD>
                <TD>
                  <OffersBox
                    name={r.name}
                    id={r.key}
                    answer={review.offers[mobileOf(r.number) ?? ""] ?? "none"}
                    checked={r.wantsOffers && canTickOffers(r, review.offers)}
                    canTick={!saving && canTickOffers(r, review.offers)}
                    noNumber={!mobileOf(r.number)}
                    ticks={ticks}
                  />
                </TD>
                <TD>
                  <RowMessage row={r} bad={bad} speaks={speakers.has(r.key)} on={addDays(r.checkOut, schedule.post_stay_days_after)} />
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-maroon-100 px-5 py-4">
        <Button variant="outline" onClick={onCancel} disabled={saving}>
          {STR.another[lang]}
        </Button>
        <InlineAlert kind="error" message={error} />
        {wanting > 0 && <p className="ms-auto text-sm font-semibold text-maroon-800">{offersStatement(wanting, lang)}</p>}
        <Button onClick={onSave} loading={saving} disabled={chosen.length === 0}>
          {STR.save[lang]} ({chosen.length})
        </Button>
      </div>
    </Card>
  );
}

function RowMessage({ row, bad, speaks, on }: { row: Row; bad: boolean; speaks: boolean; on: string }) {
  const { lang } = useLang();
  if (!row.include) return <Badge variant="gray">{row.website ? `${STR.websiteRow[lang]} (${row.website.ref})` : STR.notSaved[lang]}</Badge>;
  const badge = bad ? (
    <Badge variant="red">{STR.checkNumber[lang]}</Badge>
  ) : row.late ? (
    <Badge variant="gray">{STR.tooLate[lang]}</Badge>
  ) : speaks ? (
    <Badge variant="green">
      {`${STR.thanksOn[lang]}${COMMA[lang]} ${fmtDateShort(on, lang)}`}
    </Badge>
  ) : row.number.trim() ? (
    <Badge variant="gray">{STR.sameNumber[lang]}</Badge>
  ) : (
    <Badge variant="gold">{row.shared ? STR.companyNumber[lang] : STR.noNumber[lang]}</Badge>
  );
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {badge}
      {row.saved && <span className="text-xs text-maroon-500">{STR.savedBefore[lang]}</span>}
    </span>
  );
}

// ---------------------------------------------------------------------------

const PICKS = ["name", "arrival", "departure", "room", "phone"] as const;
type Pick = (typeof PICKS)[number];
const PICK_LABEL: Record<Pick, Localized> = { name: STR.guest, arrival: STR.arrives, departure: STR.leaves, room: STR.room, phone: STR.number };

function ColumnPicker({ sheet, columns, onPick, onCancel }: { sheet: Sheet; columns: Columns; onPick: (c: Columns) => Promise<void>; onCancel: () => void }) {
  const { lang } = useLang();
  const choices = useMemo(() => columnChoices(sheet), [sheet]);
  const [picked, setPicked] = useState<Record<Pick, number | null>>({
    name: columns.name,
    arrival: columns.arrival,
    departure: columns.departure,
    room: columns.room,
    phone: columns.phones[0] ?? null,
  });
  const next: Columns = {
    ...columns,
    name: picked.name,
    arrival: picked.arrival,
    departure: picked.departure,
    room: picked.room,
    // Left as found, a second phone column still counts.
    phones: picked.phone === (columns.phones[0] ?? null) ? columns.phones : picked.phone === null ? [] : [picked.phone],
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>{STR.columnsTitle[lang]}</CardTitle>
        <p className="mt-1 text-sm text-maroon-500">{STR.columnsHint[lang]}</p>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PICKS.map((p) => (
          <div key={p}>
            <Label htmlFor={`column-${p}`}>{PICK_LABEL[p][lang]}</Label>
            <Select
              id={`column-${p}`}
              value={picked[p] ?? ""}
              onChange={(e) => setPicked((v) => ({ ...v, [p]: e.target.value === "" ? null : Number(e.target.value) }))}
            >
              <option value="">{STR.notInFile[lang]}</option>
              {choices.map((c) => (
                <option key={c.index} value={c.index}>
                  {c.label}: {c.sample.slice(0, 30)}
                </option>
              ))}
            </Select>
          </div>
        ))}
      </CardContent>
      <div className="flex justify-between gap-3 border-t border-maroon-100 px-5 py-4">
        <Button variant="outline" onClick={onCancel}>
          {STR.another[lang]}
        </Button>
        <Button onClick={() => void onPick(next)} disabled={missingColumns(next).length > 0}>
          {STR.showList[lang]}
        </Button>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------

/** Two rooms under one name are one guest. */
const countGuests = (names: string[]) => new Set(names.map((n) => n.trim().toLowerCase())).size;

function fmtMonth(month: string, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-OM" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC", numberingSystem: "latn" }).format(new Date(`${month}-01T12:00:00Z`));
}

function SavedGuests({
  stays,
  months,
  month,
  schedule,
  actions,
}: {
  stays: SavedStay[];
  months: string[];
  month: string | null;
  schedule: ThankYouSchedule;
  actions: GuestUploadActions;
}) {
  const { lang } = useLang();
  const router = useRouter();
  const [editing, setEditing] = useState<SavedStay | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [find, setFind] = useState("");
  /** By number, as one number is one contact: true = wants offers, false = a saved tick taken back. Kept while searching. */
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  const [refused, setRefused] = useState(0);

  const words = find.trim().toLowerCase();
  const digits = words.replace(/\D/g, "");
  const shown = stays.filter((s) => !words || s.guest_name.toLowerCase().includes(words) || (digits.length > 2 && (s.phone ?? "").includes(digits)));
  const ticks = useOffersTicks(
    shown.filter((s) => s.phone && s.offers === "none").map((s) => s.id),
    (ids, on) => {
      const picked = new Set(ids);
      const phones = stays.flatMap((s) => (picked.has(s.id) && s.phone ? [s.phone] : []));
      setMarks((m) => {
        const next = { ...m };
        for (const p of phones) {
          if (on) next[p] = true;
          else delete next[p];
        }
        return next;
      });
    }
  );
  const marked = (on: boolean) => stays.filter((s) => s.phone && marks[s.phone] === on);
  const yes = countGuests(marked(true).map((s) => s.guest_name));
  const back = countGuests(marked(false).map((s) => s.guest_name));

  async function saveOffers() {
    setBusy(true);
    const phones = (on: boolean) => Array.from(new Set(marked(on).map((s) => s.phone)));
    const r = await actions.offers({ yes: phones(true), takeBack: phones(false) });
    setBusy(false);
    setError(r.ok ? null : r.error);
    if (!r.ok) return;
    setRefused(r.data.refused);
    setMarks({});
    router.refresh();
  }

  async function remove(s: SavedStay) {
    if (!window.confirm(STR.remove[lang])) return;
    setBusy(true);
    const r = await actions.remove({ id: s.id });
    setBusy(false);
    setError(r.ok ? null : r.error);
    if (r.ok) router.refresh();
  }

  return (
    <Card className="overflow-clip">
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>
            {STR.saved[lang]} {stays.length > 0 && `(${stays.length})`}
          </CardTitle>
          {months.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <Input type="search" value={find} placeholder={STR.find[lang]} aria-label={STR.find[lang]} onChange={(e) => setFind(e.target.value)} className="h-9 w-56" />
              <Select
                value={month ?? ""}
                aria-label={STR.period[lang]}
                disabled={busy || yes + back > 0}
                onChange={(e) => router.push(e.target.value ? `/guest-upload?month=${e.target.value}` : "/guest-upload", { scroll: false })}
                className="h-9 w-44"
              >
                <option value="">{STR.lastDays[lang]}</option>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {fmtMonth(m, lang)}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>
        {shown.length > 0 && <OffersToolbar ticks={ticks} disabled={busy} />}
        <InlineAlert kind="error" message={error} />
        {refused > 0 && <InlineAlert kind="error" message={`${OFFERS.refused[lang]}: ${refused}`} />}
      </CardHeader>
      {months.length === 0 ? (
        <EmptyState icon={<CheckCircle2 className="h-8 w-8" />} title={STR.empty[lang]} description={STR.emptyHint[lang]} />
      ) : shown.length === 0 ? (
        <EmptyState icon={<CheckCircle2 className="h-8 w-8" />} title={STR.noneFound[lang]} description={STR.noneFoundHint[lang]} />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>{STR.guest[lang]}</TH>
              <TH>{STR.room[lang]}</TH>
              <TH>{STR.arrives[lang]}</TH>
              <TH>{STR.leaves[lang]}</TH>
              <TH>{STR.number[lang]}</TH>
              <TH>{OFFERS.column[lang]}</TH>
              <TH>{STR.message[lang]}</TH>
              <TH aria-label={COMMON.actions[lang]} />
            </tr>
          </THead>
          <TBody>
            {shown.map((s) => (
              <TR key={s.id}>
                <TD className="font-semibold text-maroon-900">
                  <bdi>{s.guest_name}</bdi>
                </TD>
                <TD>{s.room_number ?? "—"}</TD>
                <TD className="whitespace-nowrap">{fmtDateShort(s.check_in, lang)}</TD>
                <TD className="whitespace-nowrap">{fmtDateShort(s.check_out, lang)}</TD>
                <TD>
                  <bdi dir="ltr">{s.phone ?? "—"}</bdi>
                </TD>
                <TD>
                  <OffersBox
                    name={s.guest_name}
                    id={s.id}
                    answer={s.offers}
                    checked={s.phone ? (marks[s.phone] ?? s.offers === "desk") : false}
                    canTick={!busy && Boolean(s.phone)}
                    noNumber={!s.phone}
                    ticks={ticks}
                    onTakeBack={() =>
                      setMarks(({ [s.phone ?? ""]: was, ...rest }) => (was === false ? rest : { ...rest, [s.phone ?? ""]: false }))
                    }
                  />
                </TD>
                <TD>
                  <SavedMessage stay={s} late={thankYouAt(s.check_out, schedule).getTime() <= Date.now()} withOther={stays.some((o) => carriesFor(o, s))} />
                </TD>
                <TD className="whitespace-nowrap ltr:text-right rtl:text-left">
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(s)} aria-label={`${COMMON.edit[lang]}: ${s.guest_name}`}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" className="text-crimson-700" disabled={busy} onClick={() => void remove(s)} aria-label={`${COMMON.delete[lang]}: ${s.guest_name}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {yes + back > 0 && (
        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t border-gold-300 bg-gold-50 px-5 py-3">
          <p className="me-auto text-sm font-semibold text-maroon-900" role="status">
            {[yes > 0 && offersStatement(yes, lang), back > 0 && `${OFFERS.takeBack[lang]}: ${back}.`].filter(Boolean).join(" ")}
          </p>
          <Button variant="outline" disabled={busy} onClick={() => setMarks({})}>
            {COMMON.cancel[lang]}
          </Button>
          <Button loading={busy} onClick={() => void saveOffers()}>
            {COMMON.save[lang]} ({yes + back})
          </Button>
        </div>
      )}
      {editing && <EditGuest key={editing.id} stay={editing} onClose={() => setEditing(null)} update={actions.update} />}
    </Card>
  );
}

/** `other` is on the same number at the same time and its message goes out for both, as the sender picks it (staysTogether, groupSpeaker). */
function carriesFor(other: SavedStay, s: SavedStay): boolean {
  if (other.id === s.id || !s.phone || other.phone !== s.phone || other.check_in > s.check_out || other.check_out < s.check_in) return false;
  return other.check_out > s.check_out || (other.check_out === s.check_out && other.id < s.id);
}

function SavedMessage({ stay, late, withOther }: { stay: SavedStay; late: boolean; withOther: boolean }) {
  const { lang } = useLang();
  const m = stay.thank_you;
  if (late && (!m || m.status === "cancelled")) return <Badge variant="gray">{STR.tooLate[lang]}</Badge>;
  if (!stay.phone) return <Badge variant="gold">{stay.file_phone ? STR.companyNumber[lang] : STR.noNumber[lang]}</Badge>;
  if (!m) return <Badge variant="gray">{STR.skipOther[lang]}</Badge>;
  if (m.status === "pending" && withOther) return <Badge variant="gray">{STR.sameNumber[lang]}</Badge>;
  if (m.status === "pending" || m.status === "sending")
    return (
      <Badge variant="green">
        {`${STR.thanksOn[lang]}${COMMA[lang]} ${fmtDateShort(new Date(Date.parse(m.send_at) + 4 * 3600_000).toISOString(), lang)}`}
      </Badge>
    );
  if (m.status === "sent") return <Badge variant="green">{STR.sent[lang]}</Badge>;
  if (m.status === "failed") return <Badge variant="red">{STR.failed[lang]}</Badge>;
  const why: Record<string, Localized> = { sent_with_group: STR.sameNumber, website_booking: STR.skipBooking, sent_recently: STR.skipRecent };
  return <Badge variant="gray">{(why[m.last_error ?? ""] ?? STR.skipOther)[lang]}</Badge>;
}

function EditGuest({ stay, update, onClose }: { stay: SavedStay; update: GuestUploadActions["update"]; onClose: () => void }) {
  const { lang } = useLang();
  const router = useRouter();
  const [phone, setPhone] = useState(stay.phone ?? "");
  const [checkOut, setCheckOut] = useState(stay.check_out);
  const [language, setLanguage] = useState<Lang>(stay.preferred_lang === "ar" ? "ar" : "en");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    const r = await update({ id: stay.id, phone, checkOut, lang: language });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    onClose();
    router.refresh();
  }

  return (
    <Dialog open onClose={onClose} title={STR.editTitle[lang]}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p className="font-semibold text-maroon-900">
          <bdi>{stay.guest_name}</bdi>
        </p>
        <InlineAlert kind="error" message={error} />
        <div>
          <Label htmlFor="stay-phone">{STR.number[lang]}</Label>
          <Input id="stay-phone" dir="ltr" type="tel" value={phone} placeholder="+968" onChange={(e) => setPhone(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="stay-out">{STR.leaves[lang]}</Label>
          <Input id="stay-out" type="date" value={checkOut} min={stay.check_in} required onChange={(e) => setCheckOut(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="stay-lang">{STR.language[lang]}</Label>
          <Select id="stay-lang" value={language} onChange={(e) => setLanguage(e.target.value === "ar" ? "ar" : "en")}>
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </Select>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {COMMON.cancel[lang]}
          </Button>
          <Button type="submit" loading={busy}>
            {COMMON.save[lang]}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
