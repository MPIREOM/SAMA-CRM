"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Percent, Plus } from "lucide-react";
import { useLang } from "@/components/providers/lang-provider";
import { COMMON, type Lang, type Strings } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { isCurrent, lastDay, type Offer } from "@/lib/booking-engine/offers";
import { addDays, type RatePlanLike, type TaxSettings } from "@/lib/booking-engine/pricing";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Switch } from "@/components/ui/switch";
import { setOfferEnabled } from "@/app/(crm)/(app)/offers/actions";
import { InlineAlert } from "../load-error";
import { fmtDate, localName, nightsLabel, type BadgeVariant } from "../shared";
import { OfferDialog } from "./offer-dialog";

export interface OfferRoom {
  id: string;
  slug: string;
  name_en: string;
  name_ar: string;
  base_rate_omr: number;
}

export interface OffersViewProps {
  offers: Offer[];
  rooms: OfferRoom[];
  plans: RatePlanLike[];
  taxes: TaxSettings;
  today: string;
}

const STR = {
  title: { en: "Offers", ar: "العروض" },
  subtitle: {
    en: "A set price for a set number of nights. It shows on the What's on page, in the popup and while guests book, and comes off by itself after its last day.",
    ar: "سعر ثابت لعدد محدد من الليالي. يظهر في صفحة «ماذا يحدث الآن» وفي النافذة المنبثقة وأثناء الحجز، ويختفي تلقائياً بعد آخر يوم له.",
  },
  add: { en: "New offer", ar: "عرض جديد" },
  empty: { en: "No offers yet", ar: "لا توجد عروض بعد" },
  emptyDesc: { en: "Add the first one, for example two nights at one price for a holiday.", ar: "أضيفوا العرض الأول، مثل ليلتين بسعر واحد في إجازة." },
  onNow: { en: "On the website", ar: "على الموقع" },
  starts: { en: "Starts", ar: "يبدأ" },
  ended: { en: "Ended", ar: "انتهى" },
  off: { en: "Off", ar: "متوقف" },
  booking: { en: "Can be booked", ar: "يمكن حجزه" },
  stays: { en: "Stays", ar: "الإقامات" },
  to: { en: "to", ar: "إلى" },
  inAll: { en: "taxes and fees included", ar: "شاملة الضرائب والرسوم" },
  popup: { en: "Popup", ar: "نافذة منبثقة" },
  breakfast: { en: "Breakfast included", ar: "يشمل الإفطار" },
  toggle: { en: "Show this offer and use its price", ar: "إظهار هذا العرض واستخدام سعره" },
} satisfies Strings;

function status(o: Offer, today: string, lang: Lang): { label: string; variant: BadgeVariant } {
  if (!o.enabled) return { label: STR.off[lang], variant: "gray" };
  if (isCurrent(o, today)) return { label: STR.onNow[lang], variant: "green" };
  if (today < o.book_from) return { label: `${STR.starts[lang]} ${fmtDate(o.book_from, lang)}`, variant: "gold" };
  return { label: STR.ended[lang], variant: "gray" };
}

export function OffersView({ offers, rooms, plans, taxes, today }: OffersViewProps) {
  const { lang } = useLang();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<Offer | "new" | null>(null);

  // On now and to come first, the ones that are over last.
  const over = (o: Offer) => today > lastDay(o);
  const sorted = [...offers].sort((a, b) => Number(over(a)) - Number(over(b)) || a.book_from.localeCompare(b.book_from));

  function toggle(o: Offer, enabled: boolean) {
    setError(null);
    start(async () => {
      const r = await setOfferEnabled({ id: o.id, enabled });
      if (!r.ok) setError(r.error);
      else router.refresh();
    });
  }

  const add = (
    <Button onClick={() => setEdit("new")}>
      <Plus className="h-4 w-4" />
      {STR.add[lang]}
    </Button>
  );

  return (
    <div>
      <PageHeader title={STR.title[lang]} subtitle={STR.subtitle[lang]} actions={add} />
      <div className="mb-4">
        <InlineAlert kind="error" message={error} />
      </div>

      {sorted.length === 0 ? (
        <Card>
          <EmptyState icon={<Percent className="h-8 w-8" />} title={STR.empty[lang]} description={STR.emptyDesc[lang]} action={add} />
        </Card>
      ) : (
        <ul className="space-y-4">
          {sorted.map((o) => {
            const s = status(o, today, lang);
            return (
              <li key={o.id} data-testid="offer-row">
                <Card className={cn("p-5", (!o.enabled || over(o)) && "bg-stone-50")}>
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold text-maroon-900">{lang === "ar" ? o.title_ar : o.title_en}</h2>
                        <Badge variant={s.variant}>{s.label}</Badge>
                        {o.breakfast && <Badge variant="outline">{STR.breakfast[lang]}</Badge>}
                        {o.popup && <Badge variant="outline">{STR.popup[lang]}</Badge>}
                      </div>
                      <p className="mt-0.5 text-sm text-maroon-400">
                        <bdi>{lang === "ar" ? o.title_en : o.title_ar}</bdi>
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Switch checked={o.enabled} disabled={pending} onCheckedChange={(v) => toggle(o, v)} label={STR.toggle[lang]} />
                      <Button size="sm" variant="outline" onClick={() => setEdit(o)}>
                        <Pencil className="h-3.5 w-3.5" />
                        {COMMON.edit[lang]}
                      </Button>
                    </div>
                  </div>
                  <dl className="mt-4 grid gap-x-8 gap-y-2 text-sm text-maroon-800 sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-bold text-maroon-400">{STR.booking[lang]}</dt>
                      <dd>
                        {fmtDate(o.book_from, lang)} {STR.to[lang]} {fmtDate(lastDay(o), lang)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-bold text-maroon-400">{STR.stays[lang]}</dt>
                      <dd>
                        {fmtDate(o.stay_from, lang)} {STR.to[lang]} {fmtDate(addDays(o.stay_until, 1), lang)}
                      </dd>
                    </div>
                  </dl>
                  <p className="mt-4 text-xs font-bold text-maroon-400">
                    {nightsLabel(o.nights, lang)}, {STR.inAll[lang]}
                  </p>
                  <ul className="mt-1.5 flex flex-wrap gap-2">
                    {rooms
                      .filter((r) => r.slug in o.prices)
                      .map((r) => (
                        <li key={r.slug} className="rounded-lg border border-maroon-100 bg-white px-3 py-1.5 text-sm">
                          <span className="text-maroon-500">{localName(r, lang)}</span>{" "}
                          <span className="font-bold text-maroon-900">{lang === "ar" ? `${o.prices[r.slug]} ر.ع` : `OMR ${o.prices[r.slug]}`}</span>
                        </li>
                      ))}
                  </ul>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {edit && <OfferDialog key={edit === "new" ? "new" : edit.id} offer={edit === "new" ? null : edit} rooms={rooms} plans={plans} taxes={taxes} today={today} onClose={() => setEdit(null)} />}
    </div>
  );
}
