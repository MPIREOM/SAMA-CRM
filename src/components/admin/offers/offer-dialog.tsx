"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useLang } from "@/components/providers/lang-provider";
import { COMMON, type Lang, type Strings } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Offer, PopupRepeat } from "@/lib/booking-engine/offers";
import { addDays, nightlyRates, quoteFromNightly, type RatePlanLike, type TaxSettings } from "@/lib/booking-engine/pricing";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { saveOffer } from "@/app/(crm)/(app)/offers/actions";
import { InlineAlert } from "../load-error";
import { localName, nightsLabel } from "../shared";
import type { OfferRoom } from "./offers-view";

const STR = {
  addTitle: { en: "New offer", ar: "عرض جديد" },
  editTitle: { en: "Edit offer", ar: "تعديل العرض" },
  titleEn: { en: "Name in English", ar: "الاسم بالإنجليزية" },
  titleAr: { en: "Name in Arabic", ar: "الاسم بالعربية" },
  textEn: { en: "A line or two in English (optional)", ar: "سطر أو سطران بالإنجليزية (اختياري)" },
  textAr: { en: "A line or two in Arabic (optional)", ar: "سطر أو سطران بالعربية (اختياري)" },
  nights: { en: "Nights", ar: "عدد الليالي" },
  nightsHint: { en: "The price counts for a stay of exactly this many nights.", ar: "يُحتسب السعر لإقامة بهذا العدد من الليالي تماماً." },
  prices: { en: "Price of the whole stay, in rials", ar: "سعر الإقامة كاملة بالريال" },
  pricesHint: { en: "What the guest pays for the room, all taxes and fees included. Leave a room empty to keep it out of the offer.", ar: "ما يدفعه النزيل للغرفة شاملاً كل الضرائب والرسوم. اتركوا الغرفة فارغة لاستثنائها من العرض." },
  usual: { en: "Usually", ar: "المعتاد" },
  notLower: { en: "On some of these dates this is not below the usual price. Guests then pay the usual price.", ar: "في بعض هذه التواريخ لا يقل هذا السعر عن المعتاد، وعندها يدفع النزيل السعر المعتاد." },
  bookFrom: { en: "On the website from", ar: "على الموقع من" },
  bookUntil: { en: "Last day to book", ar: "آخر يوم للحجز" },
  stayFrom: { en: "First check-in", ar: "أول تسجيل وصول" },
  stayTo: { en: "Last check-out", ar: "آخر مغادرة" },
  popup: { en: "Show it in the popup", ar: "إظهاره في النافذة المنبثقة" },
  repeat: { en: "How often one visitor sees the popup", ar: "كم مرة يرى الزائر النافذة" },
  once: { en: "Once", ar: "مرة واحدة" },
  week: { en: "Once a week", ar: "مرة في الأسبوع" },
  visit: { en: "Once on every visit", ar: "مرة في كل زيارة" },
  withCode: { en: "Promo codes work on top of this offer", ar: "رموز الخصم تعمل مع هذا العرض" },
  withCodeHint: { en: "Off: the guest gets the offer or the code, whichever is cheaper.", ar: "عند الإيقاف: يحصل النزيل على العرض أو الرمز، أيهما أرخص." },
  breakfast: { en: "Breakfast is included", ar: "يشمل الإفطار" },
  breakfastHint: { en: "Every booking with this offer gets breakfast for all its nights at no extra charge. Guests and the front desk see it on the booking.", ar: "يحصل كل حجز بهذا العرض على الإفطار لجميع الليالي من دون رسوم إضافية، ويظهر ذلك للنزيل وللاستقبال في الحجز." },
  enabled: { en: "On: show this offer and use its price", ar: "مفعّل: إظهار العرض واستخدام سعره" },
  no_prices: { en: "Add a price for at least one room.", ar: "أضيفوا سعراً لغرفة واحدة على الأقل." },
  book_dates: { en: "The last day to book is before the first one.", ar: "آخر يوم للحجز يسبق أول يوم." },
  stay_dates: { en: "The offer's nights don't fit between the first check-in and the last check-out.", ar: "عدد ليالي العرض لا يتسع بين أول وصول وآخر مغادرة." },
} satisfies Strings;

interface Form extends Omit<Offer, "id" | "prices" | "stay_until"> {
  prices: Record<string, string>;
  /** Staff think in check-out days; the record keeps the last night. */
  stay_to: string;
}

function toForm(o: Offer | null, today: string): Form {
  if (!o) {
    return {
      enabled: true, title_en: "", title_ar: "", text_en: "", text_ar: "", nights: 2, prices: {},
      book_from: today, book_until: addDays(today, 14), stay_from: today, stay_to: addDays(today, 30),
      with_code: false, breakfast: false, popup: true, popup_repeat: "once",
    };
  }
  const { id: _id, stay_until, prices, ...rest } = o;
  return { ...rest, prices: Object.fromEntries(Object.entries(prices).map(([slug, p]) => [slug, String(p)])), stay_to: addDays(stay_until, 1) };
}

/** Lowest and highest usual total for the same nights inside the offer's dates, so a typed price can be judged. */
function usualTotals(room: OfferRoom, plans: RatePlanLike[], taxes: TaxSettings, from: string, to: string, nights: number): [number, number] | null {
  if (!from || !to || nights < 1) return null;
  const totals: number[] = [];
  for (let d = from, i = 0; addDays(d, nights) <= to && i < 400; d = addDays(d, 1), i++) {
    totals.push(quoteFromNightly(nightlyRates(room.base_rate_omr, plans, room.id, d, addDays(d, nights)), taxes).total);
  }
  return totals.length > 0 ? [Math.min(...totals), Math.max(...totals)] : null;
}

export function OfferDialog({
  offer,
  rooms,
  plans,
  taxes,
  today,
  onClose,
}: {
  offer: Offer | null;
  rooms: OfferRoom[];
  plans: RatePlanLike[];
  taxes: TaxSettings;
  today: string;
  onClose: () => void;
}) {
  const { lang } = useLang();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(() => toForm(offer, today));
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));
  const usual = useMemo(
    () => new Map(rooms.map((r) => [r.slug, usualTotals(r, plans, taxes, form.stay_from, form.stay_to, form.nights)])),
    [rooms, plans, taxes, form.stay_from, form.stay_to, form.nights]
  );
  const rial = (v: number, l: Lang) => (l === "ar" ? `${v} ر.ع` : `OMR ${v}`);

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const { stay_to, prices, ...rest } = form;
      const r = await saveOffer({
        ...rest,
        id: offer?.id ?? null,
        stay_until: addDays(stay_to, -1),
        prices: Object.fromEntries(Object.entries(prices).filter(([, p]) => p.trim() !== "").map(([slug, p]) => [slug, Number(p)])),
      });
      if (!r.ok) {
        setError(r.error in STR ? STR[r.error as keyof typeof STR][lang] : r.error);
        return;
      }
      router.refresh();
      onClose();
    });
  }

  const date = (key: "book_from" | "book_until" | "stay_from" | "stay_to", label: string, min?: string) => (
    <div>
      <Label htmlFor={`of-${key}`}>{label}</Label>
      <Input id={`of-${key}`} type="date" dir="ltr" value={form[key]} min={min} onChange={(e) => e.target.value && set(key, e.target.value)} required />
    </div>
  );

  return (
    <Dialog open onClose={onClose} title={offer ? STR.editTitle[lang] : STR.addTitle[lang]} className="max-w-3xl">
      <form onSubmit={submit} className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="of-title-en">{STR.titleEn[lang]}</Label>
            <Input id="of-title-en" dir="ltr" maxLength={80} value={form.title_en} onChange={(e) => set("title_en", e.target.value)} required autoFocus />
          </div>
          <div>
            <Label htmlFor="of-title-ar">{STR.titleAr[lang]}</Label>
            <Input id="of-title-ar" dir="rtl" maxLength={80} value={form.title_ar} onChange={(e) => set("title_ar", e.target.value)} required />
          </div>
          <div>
            <Label htmlFor="of-text-en">{STR.textEn[lang]}</Label>
            <Textarea id="of-text-en" dir="ltr" rows={3} maxLength={400} value={form.text_en} onChange={(e) => set("text_en", e.target.value)} />
          </div>
          <div>
            <Label htmlFor="of-text-ar">{STR.textAr[lang]}</Label>
            <Textarea id="of-text-ar" dir="rtl" rows={3} maxLength={400} value={form.text_ar} onChange={(e) => set("text_ar", e.target.value)} />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          {date("stay_from", STR.stayFrom[lang])}
          {date("stay_to", STR.stayTo[lang], form.stay_from)}
          {date("book_from", STR.bookFrom[lang])}
          {date("book_until", STR.bookUntil[lang], form.book_from)}
        </div>

        <div className="grid gap-4 sm:grid-cols-[9rem_1fr]">
          <div>
            <Label htmlFor="of-nights">{STR.nights[lang]}</Label>
            <Input id="of-nights" type="number" min={1} max={30} value={form.nights || ""} onChange={(e) => set("nights", Math.round(Number(e.target.value)))} required />
            <p className="mt-1 text-[11px] text-maroon-400">{STR.nightsHint[lang]}</p>
          </div>
          <fieldset>
            <legend className="mb-1 text-xs font-bold text-maroon-700">{STR.prices[lang]}</legend>
            <p className="mb-2 text-[11px] text-maroon-400">{STR.pricesHint[lang]}</p>
            <ul className="divide-y divide-maroon-100 rounded-lg border border-maroon-100">
              {rooms.map((r) => {
                const range = usual.get(r.slug);
                const typed = form.prices[r.slug]?.trim() ? Number(form.prices[r.slug]) : null;
                const high = typed !== null && range && typed >= range[0];
                return (
                  <li key={r.slug} className="grid grid-cols-[1fr_7rem] items-center gap-3 px-3 py-2">
                    <label htmlFor={`of-price-${r.slug}`} className="text-sm text-maroon-900">
                      {localName(r, lang)}
                      {range && (
                        <span className="block text-[11px] text-maroon-400">
                          {STR.usual[lang]} {range[0] === range[1] ? rial(range[0], lang) : `${rial(range[0], lang)} – ${range[1]}`} · {nightsLabel(form.nights, lang)}
                        </span>
                      )}
                    </label>
                    <Input
                      id={`of-price-${r.slug}`}
                      type="number"
                      min={1}
                      step={1}
                      dir="ltr"
                      value={form.prices[r.slug] ?? ""}
                      onChange={(e) => set("prices", { ...form.prices, [r.slug]: e.target.value })}
                      className={cn(high && "border-gold-500")}
                    />
                    {high && <p className="col-span-2 text-[11px] font-semibold text-gold-700">{STR.notLower[lang]}</p>}
                  </li>
                );
              })}
            </ul>
          </fieldset>
        </div>

        <div className="space-y-4 border-t border-maroon-100 pt-5">
          <div className="flex items-start gap-3">
            <Switch checked={form.breakfast} onCheckedChange={(v) => set("breakfast", v)} label={STR.breakfast[lang]} />
            <span className="text-sm text-maroon-800">
              {STR.breakfast[lang]}
              <span className="block text-[11px] text-maroon-400">{STR.breakfastHint[lang]}</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Switch checked={form.popup} onCheckedChange={(v) => set("popup", v)} label={STR.popup[lang]} />
            <span className="text-sm text-maroon-800">{STR.popup[lang]}</span>
          </div>
          {form.popup && (
            <div className="max-w-xs">
              <Label htmlFor="of-repeat">{STR.repeat[lang]}</Label>
              <Select id="of-repeat" value={form.popup_repeat} onChange={(e) => set("popup_repeat", e.target.value as PopupRepeat)}>
                <option value="once">{STR.once[lang]}</option>
                <option value="week">{STR.week[lang]}</option>
                <option value="visit">{STR.visit[lang]}</option>
              </Select>
            </div>
          )}
          <div className="flex items-start gap-3">
            <Switch checked={form.with_code} onCheckedChange={(v) => set("with_code", v)} label={STR.withCode[lang]} />
            <span className="text-sm text-maroon-800">
              {STR.withCode[lang]}
              <span className="block text-[11px] text-maroon-400">{STR.withCodeHint[lang]}</span>
            </span>
          </div>
          <div className="flex items-center gap-3">
            <Switch checked={form.enabled} onCheckedChange={(v) => set("enabled", v)} label={STR.enabled[lang]} />
            <span className="text-sm font-bold text-maroon-800">{STR.enabled[lang]}</span>
          </div>
        </div>

        <InlineAlert kind="error" message={error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
            {COMMON.cancel[lang]}
          </Button>
          <Button type="submit" loading={pending}>
            {offer ? COMMON.save[lang] : COMMON.add[lang]}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
