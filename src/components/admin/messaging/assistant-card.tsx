"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bot, RotateCcw, Send } from "lucide-react";
import { useLang } from "@/components/providers/lang-provider";
import { COMMON, type Strings } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { pictureNote } from "@/lib/bot/picture-record";
import { saveAssistant, tryAssistant, type TriedReply } from "@/app/(crm)/(app)/messaging/actions";
import { SentPicture } from "@/components/inbox/sent-picture";
import { InlineAlert } from "../load-error";

// The WhatsApp assistant's switch, its settings, and a box to try it out
// without sending anything to a guest.

export interface AssistantState {
  enabled: boolean;
  only_phones: string;
  extra_knowledge: string;
  pause_hours: number;
  max_replies_per_day: number;
  /** ANTHROPIC_API_KEY is set on this deployment. */
  keySet: boolean;
  /** Migration 0016 is applied. */
  dbReady: boolean;
}

const STR = {
  title: { en: "WhatsApp assistant", ar: "مساعد واتساب الآلي" },
  on: { en: "Answer guests on WhatsApp automatically", ar: "الرد على الضيوف في واتساب تلقائياً" },
  intro: {
    en: "Answers guest messages in Arabic or English at any hour: hotel questions, live availability and prices, pictures from the website when a guest asks to see something, and a link to book. For groups it works out the rooms and the price, with 10% off from 6 rooms, and emails the desk when a group wants to book. It hands over to the desk — and stops answering that chat — for existing bookings, complaints, payment, or anything it does not know, and whenever a staff member replies.",
    ar: "يردّ على رسائل الضيوف بالعربية أو الإنجليزية في أي وقت: أسئلة الفندق، التوفر والأسعار المباشرة، صور من الموقع عندما يطلبها الضيف، ورابط الحجز. وللمجموعات يحسب عدد الغرف والسعر، بخصم 10٪ ابتداءً من 6 غرف، ويراسل الاستقبال بالبريد عندما ترغب مجموعة في الحجز. يحوّل المحادثة إلى الاستقبال — ويتوقف عن الرد فيها — عند الحجوزات القائمة والشكاوى والدفع وكل ما لا يعرفه، وعند ردّ أحد الموظفين.",
  },
  key: { en: "AI key", ar: "مفتاح الذكاء الاصطناعي" },
  db: { en: "Database update", ar: "تحديث قاعدة البيانات" },
  ready: { en: "Ready", ar: "جاهز" },
  missing: { en: "Missing", ar: "غير متوفر" },
  onlyPhones: { en: "Answer only these numbers (leave empty for all guests)", ar: "الرد على هذه الأرقام فقط (اتركوه فارغاً لجميع الضيوف)" },
  onlyPhonesHint: { en: "For trying it on your own phone first. Comma-separated, with country code.", ar: "لتجربته على هاتفكم أولاً. أرقام مفصولة بفواصل مع رمز الدولة." },
  pauseHours: { en: "Stay quiet after staff reply (hours)", ar: "التوقف بعد رد الموظف (ساعات)" },
  maxReplies: { en: "Most replies per guest per day", ar: "أقصى عدد ردود للضيف في اليوم" },
  knowledge: { en: "Extra facts the assistant may use", ar: "معلومات إضافية يستخدمها المساعد" },
  knowledgeHint: {
    en: "Rooms, prices, check-in times, the cancellation policy, contacts and add-ons are read from the system automatically. Add here what is not in the system: restaurant hours, breakfast, pool, parking, pets, the road and 4WD rule, nearby sights. Anything not written here or in the system, the assistant passes to the desk.",
    ar: "تُقرأ الغرف والأسعار وأوقات الوصول وسياسة الإلغاء وبيانات التواصل والخدمات الإضافية من النظام تلقائياً. أضيفوا هنا ما ليس في النظام: أوقات المطعم، الإفطار، المسبح، المواقف، الحيوانات الأليفة، الطريق وشرط الدفع الرباعي، المعالم القريبة. وما لم يُكتب هنا أو في النظام يحوّله المساعد إلى الاستقبال.",
  },
  saved: { en: "Assistant settings saved", ar: "تم حفظ إعدادات المساعد" },
  tryTitle: { en: "Try it", ar: "جرّبوه" },
  tryHint: { en: "Write as a guest would. Nothing is sent to WhatsApp or saved. Uses the facts saved above.", ar: "اكتبوا كما يكتب الضيف. لا يُرسل شيء إلى واتساب ولا يُحفظ. يستخدم المعلومات المحفوظة أعلاه." },
  tryPlaceholder: { en: "e.g. Do you have a room for 2 adults this Thursday for two nights?", ar: "مثال: هل لديكم غرفة لشخصين يوم الخميس لليلتين؟" },
  ask: { en: "Ask", ar: "اسأل" },
  reset: { en: "Start over", ar: "بدء من جديد" },
  handoff: { en: "Hands over to the desk", ar: "يحوّل إلى الاستقبال" },
  noReply: { en: "(no reply — the desk would be notified)", ar: "(لا يوجد رد — سيُبلَّغ الاستقبال)" },
} satisfies Strings;

type Turn = { role: "user" | "assistant"; content: string; handoff?: string | null; pictures?: TriedReply["pictures"] };

/** A turn as the assistant would find it in a real conversation, pictures included. */
const asHistory = ({ role, content, pictures }: Turn) => ({ role, content: [content, ...(pictures ?? []).map((p) => pictureNote(p.caption))].filter(Boolean).join("\n") });

export function AssistantCard({ assistant, isAdmin }: { assistant: AssistantState; isAdmin: boolean }) {
  const { lang } = useLang();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [asking, startAsk] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [onlyPhones, setOnlyPhones] = useState(assistant.only_phones);
  const [knowledge, setKnowledge] = useState(assistant.extra_knowledge);
  const [pauseHours, setPauseHours] = useState(String(assistant.pause_hours));
  const [maxReplies, setMaxReplies] = useState(String(assistant.max_replies_per_day));
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");

  // After a save the server echoes the normalised numbers; show those.
  useEffect(() => setOnlyPhones(assistant.only_phones), [assistant.only_phones]);

  const dirty =
    onlyPhones.trim() !== assistant.only_phones ||
    knowledge.trim() !== assistant.extra_knowledge ||
    pauseHours !== String(assistant.pause_hours) ||
    maxReplies !== String(assistant.max_replies_per_day);

  function save(enabled: boolean) {
    setError(null);
    setNotice(null);
    start(async () => {
      const r = await saveAssistant({
        enabled,
        only_phones: onlyPhones,
        extra_knowledge: knowledge,
        pause_hours: Number(pauseHours) || assistant.pause_hours,
        max_replies_per_day: Number(maxReplies) || assistant.max_replies_per_day,
      });
      if (!r.ok) setError(r.error);
      else {
        setNotice(STR.saved[lang]);
        router.refresh();
      }
    });
  }

  function ask() {
    const text = question.trim();
    if (!text || asking) return;
    const history: Turn[] = [...turns, { role: "user", content: text }];
    setTurns(history);
    setQuestion("");
    setError(null);
    startAsk(async () => {
      const r = await tryAssistant({ history: history.map(asHistory) });
      if (!r.ok) {
        setError(r.error);
        setTurns(turns);
        setQuestion(text);
        return;
      }
      setTurns([...history, { role: "assistant", content: r.data?.text ?? (r.data?.pictures.length ? "" : STR.noReply[lang]), handoff: r.data?.handoff ?? null, pictures: r.data?.pictures ?? [] }]);
    });
  }

  return (
    <Card className="mb-6" data-testid="assistant-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-gold-600" aria-hidden="true" />
          {STR.title[lang]}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-maroon-600">{STR.intro[lang]}</p>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <label className="flex items-center gap-3 text-sm font-semibold text-maroon-800">
            <Switch checked={assistant.enabled} disabled={!isAdmin || pending} onCheckedChange={(v) => save(v)} label={STR.on[lang]} />
            {STR.on[lang]}
            <Badge variant={assistant.enabled ? "green" : "gray"}>{assistant.enabled ? COMMON.on[lang] : COMMON.off[lang]}</Badge>
          </label>
          <span className="flex items-center gap-2 text-xs text-maroon-500">
            {STR.key[lang]}
            <Badge variant={assistant.keySet ? "green" : "gray"}>{assistant.keySet ? STR.ready[lang] : STR.missing[lang]}</Badge>
          </span>
          <span className="flex items-center gap-2 text-xs text-maroon-500">
            {STR.db[lang]}
            <Badge variant={assistant.dbReady ? "green" : "gray"}>{assistant.dbReady ? STR.ready[lang] : STR.missing[lang]}</Badge>
          </span>
        </div>
        <InlineAlert kind="error" message={error} />
        <InlineAlert kind="success" message={notice} />

        {isAdmin && (
          <>
            <div className="grid gap-3 md:grid-cols-3">
              <div className="md:col-span-1">
                <label htmlFor="assistant-phones" className="mb-1 block text-xs font-semibold text-maroon-500">
                  {STR.onlyPhones[lang]}
                </label>
                <Input id="assistant-phones" dir="ltr" value={onlyPhones} disabled={pending} onChange={(e) => setOnlyPhones(e.target.value)} placeholder="+9689xxxxxxx" />
                <p className="mt-1 text-xs text-maroon-400">{STR.onlyPhonesHint[lang]}</p>
              </div>
              <div>
                <label htmlFor="assistant-pause" className="mb-1 block text-xs font-semibold text-maroon-500">
                  {STR.pauseHours[lang]}
                </label>
                <Input id="assistant-pause" type="number" min={1} max={168} dir="ltr" value={pauseHours} disabled={pending} onChange={(e) => setPauseHours(e.target.value)} />
              </div>
              <div>
                <label htmlFor="assistant-max" className="mb-1 block text-xs font-semibold text-maroon-500">
                  {STR.maxReplies[lang]}
                </label>
                <Input id="assistant-max" type="number" min={1} max={200} dir="ltr" value={maxReplies} disabled={pending} onChange={(e) => setMaxReplies(e.target.value)} />
              </div>
            </div>
            <div>
              <label htmlFor="assistant-knowledge" className="mb-1 block text-xs font-semibold text-maroon-500">
                {STR.knowledge[lang]}
              </label>
              <Textarea id="assistant-knowledge" dir="auto" rows={6} maxLength={8000} value={knowledge} disabled={pending} onChange={(e) => setKnowledge(e.target.value)} />
              <p className="mt-1 text-xs text-maroon-400">{STR.knowledgeHint[lang]}</p>
            </div>
            <Button loading={pending} disabled={!dirty} onClick={() => save(assistant.enabled)}>
              {COMMON.save[lang]}
            </Button>

            <div className="rounded-lg border border-maroon-100 bg-maroon-50/40 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-maroon-900">{STR.tryTitle[lang]}</p>
                {turns.length > 0 && (
                  <Button variant="outline" size="sm" disabled={asking} onClick={() => setTurns([])}>
                    <RotateCcw className="h-4 w-4" />
                    {STR.reset[lang]}
                  </Button>
                )}
              </div>
              <p className="mb-3 text-xs text-maroon-400">{STR.tryHint[lang]}</p>
              {turns.length > 0 && (
                <div className="mb-3 flex flex-col gap-2" data-testid="assistant-try-thread">
                  {turns.map((t, i) => (
                    <div key={i} className={cn("max-w-[85%]", t.role === "assistant" ? "self-end" : "self-start")}>
                      {t.content && (
                        <div
                          dir="auto"
                          className={cn(
                            "whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm shadow-sm",
                            t.role === "assistant" ? "bg-maroon-800 text-gold-100" : "border border-maroon-100 bg-white text-maroon-900"
                          )}
                        >
                          {t.content}
                        </div>
                      )}
                      {t.pictures?.map((p) => (
                        <div key={p.url} dir="auto" className="mt-1 w-56 rounded-2xl bg-maroon-800 px-2 py-2 text-sm text-gold-100 shadow-sm">
                          <SentPicture url={p.url} caption={p.caption} />
                        </div>
                      ))}
                      {t.handoff && (
                        <p className="mt-1 px-1 text-[11px] font-semibold text-gold-700" dir="auto">
                          {STR.handoff[lang]}: {t.handoff}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[16rem] flex-1">
                  <Input
                    dir="auto"
                    value={question}
                    disabled={asking}
                    onChange={(e) => setQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") ask();
                    }}
                    placeholder={STR.tryPlaceholder[lang]}
                    aria-label={STR.tryTitle[lang]}
                  />
                </div>
                <Button loading={asking} disabled={!question.trim()} onClick={ask}>
                  <Send className="h-4 w-4" />
                  {STR.ask[lang]}
                </Button>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
