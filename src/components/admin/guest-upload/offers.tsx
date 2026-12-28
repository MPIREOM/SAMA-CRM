"use client";

// The box for a guest who told the desk they want offers. Never pre-ticked:
// the desk ticks each guest, a run of guests between two clicks, or in an
// upload all of them, and reads what the ticks say before saving.

import { useRef, useState } from "react";
import { CheckCheck, ListChecks } from "lucide-react";
import { useLang } from "@/components/providers/lang-provider";
import { COMMON, type Lang, type Strings } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { OffersAnswer } from "@/lib/marketing-consent";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const OFFERS = {
  column: { en: "Wants offers", ar: "يرغب بالعروض" },
  several: { en: "Tick several", ar: "تحديد عدة ضيوف" },
  stopSeveral: { en: "Done ticking", ar: "إنهاء التحديد" },
  all: { en: "Tick all", ar: "تحديد الكل" },
  none: { en: "Untick all", ar: "إلغاء تحديد الكل" },
  allHint: {
    en: "Ask the guests, press Tick all, then untick anyone who said no or was not asked.",
    ar: "اسألوا الضيوف، ثم اضغطوا «تحديد الكل»، ثم ألغوا تحديد من رفض أو لم يُسأل.",
  },
  first: { en: "Tick the first guest.", ar: "حدّدوا أول ضيف." },
  last: { en: "Now tick the last one. Everyone between them is ticked too.", ar: "حدّدوا الآن آخر ضيف، وسيُحدَّد كل من بينهما." },
  hint: { en: "For guests who told you they want offers.", ar: "للضيوف الذين أخبروكم برغبتهم في العروض." },
  noNumber: { en: "Needs a mobile number first", ar: "يلزم رقم جوال أولاً" },
  saidYes: { en: "Said yes already", ar: "وافق مسبقاً" },
  optedOut: { en: "This guest opted out. If they changed their mind, switch it on in their profile.", ar: "هذا الضيف غير موافق. إن غيّر رأيه ففعّلوا ذلك من ملفه." },
  takeBack: { en: "Tick taken back", ar: "تراجع عن التحديد" },
  refused: { en: "Opted out, so not ticked", ar: "غير موافقين، فلم يُحدَّدوا" },
  recorded: { en: "want offers", ar: "يرغبون بالعروض" },
  notRecorded: {
    en: "The guests are saved, but the offers ticks are not. Tick them again in the list below.",
    ar: "حُفظ الضيوف، لكن تحديد العروض لم يُحفظ. حدّدوهم مرة أخرى في القائمة أدناه.",
  },
} satisfies Strings;

/** What the ticks say, with the count. The desk reads it before saving. */
export function offersStatement(count: number, lang: Lang): string {
  if (lang === "ar") {
    if (count === 1) return "ضيف واحد محدّد: أخبرنا هذا الضيف أنه يرغب في استلام العروض.";
    if (count === 2) return "ضيفان محدّدان: أخبرنا كل منهما أنه يرغب في استلام العروض.";
    return `${count} ${count <= 10 ? "ضيوف محدّدين" : "ضيفاً محدّداً"}: أخبرنا كل واحد منهم أنه يرغب في استلام العروض.`;
  }
  return count === 1 ? "1 guest ticked. This guest told us they want offers." : `${count} guests ticked. Each of these guests told us they want offers.`;
}

/** Ticking one guest, or all between two: in "tick several" mode by two clicks, otherwise with Shift. `keys` = the guests who can be ticked, in the order shown. */
export function useOffersTicks(keys: string[], set: (keys: string[], on: boolean) => void) {
  const [several, setSeveral] = useState(false);
  const [anchor, setAnchor] = useState<string | null>(null);
  const last = useRef<string | null>(null);

  function tick(key: string, on: boolean, shift: boolean) {
    const from = several ? anchor : shift ? last.current : null;
    const a = from === null ? -1 : keys.indexOf(from);
    const b = keys.indexOf(key);
    if (a >= 0) set(keys.slice(Math.min(a, b), Math.max(a, b) + 1), true);
    else set([key], several || on);
    if (several) setAnchor(a < 0 ? key : null);
    last.current = key;
  }

  return {
    tick,
    /** Everyone who can be ticked, on the desk's press only. */
    tickAll: (on: boolean) => {
      setSeveral(false);
      setAnchor(null);
      last.current = null;
      set(keys, on);
    },
    count: keys.length,
    anchor,
    several,
    toggle: () => {
      setSeveral((v) => !v);
      setAnchor(null);
    },
  };
}
export type OffersTicks = ReturnType<typeof useOffersTicks>;

/** `allTicked` = set where the list has "Tick all", once pressed it takes the ticks off again. */
export function OffersToolbar({ ticks, disabled, allTicked }: { ticks: OffersTicks; disabled?: boolean; allTicked?: boolean }) {
  const { lang } = useLang();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-maroon-600">
      {allTicked !== undefined && (
        <Button type="button" size="sm" variant="outline" disabled={disabled || ticks.count === 0} onClick={() => ticks.tickAll(!allTicked)}>
          <CheckCheck className="h-4 w-4" />
          {allTicked ? OFFERS.none[lang] : OFFERS.all[lang]}
        </Button>
      )}
      <Button type="button" size="sm" variant={ticks.several ? "gold" : "outline"} aria-pressed={ticks.several} disabled={disabled} onClick={ticks.toggle}>
        <ListChecks className="h-4 w-4" />
        {ticks.several ? OFFERS.stopSeveral[lang] : OFFERS.several[lang]}
      </Button>
      <span role="status">
        <span className="font-semibold text-maroon-800">{OFFERS.column[lang]}:</span>{" "}
        {ticks.several ? (ticks.anchor === null ? OFFERS.first[lang] : OFFERS.last[lang]) : allTicked === undefined ? OFFERS.hint[lang] : OFFERS.allHint[lang]}
      </span>
    </div>
  );
}

export function OffersBox({
  name,
  id,
  answer,
  checked,
  canTick,
  noNumber,
  ticks,
  onTakeBack,
}: {
  name: string;
  /** The guest's key among the ones that can be ticked. */
  id: string;
  answer: OffersAnswer;
  checked: boolean;
  canTick: boolean;
  noNumber: boolean;
  ticks: OffersTicks;
  /** Set where a tick saved earlier can be taken back. */
  onTakeBack?: () => void;
}) {
  const { lang } = useLang();
  if (answer === "no")
    return (
      <span title={OFFERS.optedOut[lang]}>
        <Badge variant="gray">{COMMON.optedOut[lang]}</Badge>
      </span>
    );
  const said = answer === "yes" || (answer === "desk" && !onTakeBack);
  return (
    <span className="flex items-center gap-2" title={said ? OFFERS.saidYes[lang] : noNumber ? OFFERS.noNumber[lang] : undefined}>
      <input
        type="checkbox"
        checked={checked || said}
        disabled={said || !canTick}
        onChange={(e) => (answer === "desk" && onTakeBack ? onTakeBack() : ticks.tick(id, e.target.checked, Boolean((e.nativeEvent as MouseEvent).shiftKey)))}
        className={cn("h-5 w-5 accent-jabal-700 disabled:opacity-50", ticks.anchor === id && "ring-2 ring-gold-400 ring-offset-1")}
        aria-label={`${OFFERS.column[lang]}: ${name}`}
      />
      {said && <span className="text-xs text-maroon-500">{OFFERS.saidYes[lang]}</span>}
    </span>
  );
}
