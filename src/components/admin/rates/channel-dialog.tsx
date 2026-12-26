"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useLang } from "@/components/providers/lang-provider";
import { COMMON, type Strings } from "@/lib/i18n";
import { MAX_PERCENT, MIN_PERCENT, channelPrice, shortOmr, type BookingChannel } from "@/lib/booking-engine/channels";
import type { TaxSettings } from "@/lib/booking-engine/pricing";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { removeChannel, saveChannel } from "@/components/admin/demo/actions";
import { InlineAlert } from "../load-error";

const STR = {
  add: { en: "Add a channel", ar: "إضافة قناة" },
  edit: { en: "Channel rule", ar: "قاعدة القناة" },
  name: { en: "Name", ar: "الاسم" },
  percent: { en: "Difference from the website's price (%)", ar: "الفرق عن سعر الموقع (%)" },
  percentHint: { en: "15 makes it 15% higher, -10 makes it 10% lower, 0 keeps the same price.", ar: "15 تجعله أعلى بنسبة 15%، و-10 تجعله أقل بنسبة 10%، و0 تبقي السعر نفسه." },
  example: { en: "A room at OMR 50 on the website shows as", ar: "غرفة بسعر 50 ر.ع في الموقع تظهر هنا بسعر" },
  taxes: { en: "Show its prices with taxes and fees", ar: "عرض أسعارها شاملة الضرائب والرسوم" },
  taxesHint: { en: "Turn on if the channel asks for the full price the guest pays.", ar: "فعّله إذا كانت القناة تطلب السعر الكامل الذي يدفعه النزيل." },
  active: { en: "Selling on this channel", ar: "البيع على هذه القناة" },
  remove: { en: "Remove", ar: "حذف" },
  confirmRemove: { en: "Remove this channel from the list? Bookings that came from it keep its name.", ar: "حذف هذه القناة من القائمة؟ الحجوزات التي جاءت منها تحتفظ باسمها." },
  badNumber: { en: "Check the difference: a number between -90 and 300.", ar: "يرجى مراجعة الفرق: رقم بين -90 و300." },
} satisfies Strings;

const BLANK = { name: "", percent: "0", with_taxes: false, active: true };

export function ChannelDialog({
  channel,
  taxes,
  onClose,
  onSaved,
}: {
  channel: BookingChannel | "new" | null;
  taxes: TaxSettings;
  onClose: () => void;
  /** The saved channel's id, or null when it was removed. */
  onSaved: (id: string | null) => void;
}) {
  const { lang } = useLang();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState(BLANK);

  useEffect(() => {
    setError(null);
    setF(
      channel && channel !== "new"
        ? { name: channel.name, percent: String(channel.percent), with_taxes: channel.with_taxes, active: channel.active }
        : BLANK
    );
  }, [channel]);

  if (!channel) return null;
  const id = channel === "new" ? null : channel.id;
  const percent = Number(f.percent);
  const percentOk = f.percent.trim() !== "" && Number.isFinite(percent) && percent >= MIN_PERCENT && percent <= MAX_PERCENT;

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!percentOk) return setError(STR.badNumber[lang]);
    start(async () => {
      const r = await saveChannel({ id, name: f.name, percent, with_taxes: f.with_taxes, active: f.active });
      if (!r.ok) return setError(r.error);
      router.refresh();
      onSaved(r.data.id);
    });
  }

  function remove() {
    if (!id || !window.confirm(STR.confirmRemove[lang])) return;
    setError(null);
    start(async () => {
      const r = await removeChannel({ id });
      if (!r.ok) return setError(r.error);
      router.refresh();
      onSaved(null);
    });
  }

  return (
    <Dialog open onClose={onClose} title={id ? STR.edit[lang] : STR.add[lang]}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <Label htmlFor="ch-name">{STR.name[lang]}</Label>
          <Input id="ch-name" value={f.name} maxLength={40} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        </div>
        <div>
          <Label htmlFor="ch-pct">{STR.percent[lang]}</Label>
          <Input id="ch-pct" type="number" step="0.5" min={MIN_PERCENT} max={MAX_PERCENT} dir="ltr" value={f.percent} onChange={(e) => setF({ ...f, percent: e.target.value })} required />
          <p className="mt-1 text-xs text-maroon-400">{STR.percentHint[lang]}</p>
          {percentOk && (
            <p className="mt-1 text-xs font-semibold text-maroon-800">
              {STR.example[lang]} {lang === "ar" ? `${shortOmr(channelPrice(50, { percent, with_taxes: f.with_taxes }, taxes))} ر.ع` : `OMR ${shortOmr(channelPrice(50, { percent, with_taxes: f.with_taxes }, taxes))}`}
            </p>
          )}
        </div>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-maroon-800">{STR.taxes[lang]}</p>
            <p className="text-xs text-maroon-400">{STR.taxesHint[lang]}</p>
          </div>
          <Switch checked={f.with_taxes} onCheckedChange={(v) => setF({ ...f, with_taxes: v })} label={STR.taxes[lang]} />
        </div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-maroon-800">{STR.active[lang]}</p>
          <Switch checked={f.active} onCheckedChange={(v) => setF({ ...f, active: v })} label={STR.active[lang]} />
        </div>
        <InlineAlert kind="error" message={error} />
        <div className="flex items-center gap-2">
          {id && (
            <Button type="button" variant="ghost" className="text-crimson-700" disabled={pending} onClick={remove}>
              {STR.remove[lang]}
            </Button>
          )}
          <span className="flex-1" />
          <Button type="button" variant="outline" onClick={onClose}>
            {COMMON.cancel[lang]}
          </Button>
          <Button type="submit" loading={pending}>
            {COMMON.save[lang]}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
