"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ListChecks, Undo2 } from "lucide-react";
import { useLang } from "@/components/providers/lang-provider";
import type { Strings } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { shortOmr, type ChannelTask } from "@/lib/booking-engine/channels";
import type { ChannelTodo } from "@/lib/bk/channel-nights";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { markChannelMatches, tickChannelTask } from "@/components/admin/demo/actions";
import { InlineAlert } from "../load-error";
import { WEEKDAYS, fmtDate, localName } from "../shared";
import type { RateType } from "./rates-view";

const STR = {
  title: { en: "To change on", ar: "المطلوب تغييره على" },
  hint: { en: "Change each line on its own site, then tick it here. The list covers the next 12 months.", ar: "غيّر كل سطر في موقع القناة، ثم ضع علامة هنا. تغطي القائمة الأشهر الـ 12 القادمة." },
  fresh: { en: "Start here. If it already shows the prices and rooms below, press the button. If not, set each line there and tick it.", ar: "ابدأ من هنا. إذا كانت تعرض بالفعل الأسعار والغرف أدناه، اضغط الزر. وإلا فاضبط كل سطر هناك وضع علامة عليه." },
  matches: { en: "It already matches", ar: "كل شيء مطابق بالفعل" },
  confirmMatches: { en: "Tick everything? Only do this if the channel shows every price and room count exactly as it is here.", ar: "وضع علامة على الكل؟ افعل ذلك فقط إذا كانت القناة تعرض كل الأسعار وأعداد الغرف كما هي هنا تماماً." },
  done: { en: "Everything is up to date.", ar: "كل شيء محدّث." },
  urgent: { en: "Do this first: it can sell more rooms than you have", ar: "ابدأ بهذا: يمكنها بيع غرف أكثر مما لديك" },
  close: { en: "Close it (0 rooms)", ar: "أغلقه (0 غرف)" },
  rooms: { en: "rooms", ar: "غرف" },
  room: { en: "room", ar: "غرفة" },
  was: { en: "was", ar: "كان" },
  tick: { en: "Done", ar: "تم" },
  undo: { en: "Undo", ar: "تراجع" },
  ticked: { en: "Ticked", ar: "تم" },
  more: { en: "Show all", ar: "عرض الكل" },
  to: { en: "to", ar: "إلى" },
  night: { en: "Night of", ar: "ليلة" },
  nights: { en: "Nights of", ar: "ليالي" },
} satisfies Strings;

const FIRST = 8;

const keyOf = (t: ChannelTask) => [t.kind, t.type_id, t.start, t.end, t.weekdays?.join("") ?? "", t.from, t.to].join("|");

/** One channel's hand-typed changes, each with a tick. */
export function ChannelTodoCard({ todo, types }: { todo: ChannelTodo; types: RateType[] }) {
  const { lang } = useLang();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [last, setLast] = useState<ChannelTask | null>(null);

  // A fresh list from the server replaces what was hidden while saving.
  useEffect(() => setHidden([]), [todo]);

  const tasks = todo.tasks.filter((t) => !hidden.includes(keyOf(t)));
  const shown = all ? tasks : tasks.slice(0, FIRST);
  const typeName = (id: string) => localName(types.find((t) => t.id === id) ?? null, lang);

  function save(t: ChannelTask, value: number | null, undo: boolean) {
    setError(null);
    if (!undo) setHidden((h) => [...h, keyOf(t)]);
    start(async () => {
      const r = await tickChannelTask({ channel_id: todo.channel_id, kind: t.kind, type_id: t.type_id, start: t.start, end: t.end, weekdays: t.weekdays, value });
      if (!r.ok) {
        setHidden((h) => h.filter((k) => k !== keyOf(t)));
        setError(r.error);
        return;
      }
      setLast(undo ? null : t);
      router.refresh();
    });
  }

  function matchAll() {
    if (!window.confirm(STR.confirmMatches[lang])) return;
    setError(null);
    start(async () => {
      const r = await markChannelMatches({ channel_id: todo.channel_id });
      if (!r.ok) setError(r.error);
      else {
        setLast(null);
        router.refresh();
      }
    });
  }

  const what = (t: ChannelTask): string => {
    if (t.kind === "price") return lang === "ar" ? `${shortOmr(t.to)} ر.ع` : `OMR ${shortOmr(t.to)}`;
    return t.to === 0 ? STR.close[lang] : `${t.to} ${t.to === 1 ? STR.room[lang] : STR.rooms[lang]}`;
  };
  const when = (t: ChannelTask): string => {
    const days = t.weekdays ? ` · ${t.weekdays.map((d) => WEEKDAYS[d]?.[lang] ?? d).join(lang === "ar" ? "، " : ", ")}` : "";
    return (t.start === t.end ? `${STR.night[lang]} ${fmtDate(t.start, lang)}` : `${STR.nights[lang]} ${fmtDate(t.start, lang)} ${STR.to[lang]} ${fmtDate(t.end, lang)}`) + days;
  };

  return (
    <Card className="mb-6" data-testid={`channel-todo-${todo.channel_id}`}>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2">
            <ListChecks className="h-5 w-5 text-gold-600" />
            <span>
              {STR.title[lang]} <bdi>{todo.name}</bdi>
              {tasks.length > 0 ? ` (${tasks.length})` : ""}
            </span>
          </CardTitle>
          {tasks.length > 0 && <p className="mt-1 text-xs text-maroon-500">{todo.fresh ? STR.fresh[lang] : STR.hint[lang]}</p>}
        </div>
        {tasks.length > 0 && (
          <Button size="sm" variant={todo.fresh ? "gold" : "outline"} disabled={pending} onClick={matchAll}>
            {STR.matches[lang]}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <InlineAlert kind="error" message={error} />
        {tasks.length === 0 ? (
          <p className="flex items-center gap-2 text-sm font-semibold text-jabal-700">
            <Check className="h-4 w-4" />
            {STR.done[lang]}
          </p>
        ) : (
          <ul className="divide-y divide-maroon-100">
            {shown.map((t) => (
              <li key={keyOf(t)} className={cn("flex items-center gap-3 py-2.5", t.urgent && "-mx-2 rounded-lg bg-crimson-50 px-2")}>
                <div className="min-w-0 flex-1 text-sm">
                  <p className="text-maroon-900">
                    <span className="font-semibold">{typeName(t.type_id)}:</span> <span className="font-extrabold">{what(t)}</span>
                    {t.from !== null && (
                      <span className="text-xs text-maroon-400">
                        {" "}
                        ({STR.was[lang]} {shortOmr(t.from)})
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-maroon-600">{when(t)}</p>
                  {t.urgent && <p className="text-xs font-bold text-crimson-700">{STR.urgent[lang]}</p>}
                </div>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => save(t, t.to, false)} aria-label={`${STR.tick[lang]}: ${typeName(t.type_id)}, ${what(t)}, ${when(t)}`}>
                  <Check className="h-4 w-4" />
                  {STR.tick[lang]}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {tasks.length > shown.length && (
            <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
              {STR.more[lang]} ({tasks.length})
            </Button>
          )}
          {last && (
            <button type="button" disabled={pending} onClick={() => save(last, last.from, true)} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-maroon-500 underline underline-offset-2">
              <Undo2 className="h-3.5 w-3.5" />
              {STR.undo[lang]}: {typeName(last.type_id)}, {what(last)}
            </button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
