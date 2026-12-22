"use client";

import { useLang } from "@/components/providers/lang-provider";
import type { Strings } from "@/lib/i18n";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { YCloudConnectionStatus } from "./whatsapp-setup-types";

// Steps 1 and 2 of the WhatsApp setup page when the number is connected
// through YCloud (YCLOUD_API_KEY is set): variables, number, webhook.

const STR = {
  step1: { en: "1 · YCloud connection", ar: "1 · الاتصال عبر YCloud" },
  step2: { en: "2 · Webhook (guest messages and receipts)", ar: "2 · Webhook (رسائل النزلاء والإيصالات)" },
  set: { en: "set", ar: "مضبوط" },
  missing: { en: "missing", ar: "غير مضبوط" },
  envHint: {
    en: "Set in Vercel → Project → Settings → Environment Variables (Production); changes take effect after a redeploy. Never paste the key anywhere else.",
    ar: "تُضبط في Vercel → المشروع → Settings → Environment Variables (Production) وتسري بعد إعادة النشر. لا تلصقوا المفتاح في أي مكان آخر.",
  },
  number: { en: "Phone number", ar: "رقم الهاتف" },
  name: { en: "display name", ar: "الاسم الظاهر" },
  quality: { en: "quality", ar: "الجودة" },
  limit: { en: "daily limit", ar: "الحد اليومي" },
  account: { en: "WhatsApp Business Account", ar: "حساب واتساب للأعمال" },
  address: { en: "Address to enter in YCloud → Developers → Webhook", ar: "العنوان الذي يُدخل في YCloud → Developers → Webhook" },
  events: { en: "Events to select", ar: "الأحداث المطلوب اختيارها" },
  secretHint: {
    en: "YCloud shows a signing secret for the endpoint. Save it in Vercel as YCLOUD_WEBHOOK_SECRET and redeploy.",
    ar: "يعرض YCloud رمز توقيع لنقطة الاستقبال. احفظوه في Vercel باسم YCLOUD_WEBHOOK_SECRET ثم أعيدوا النشر.",
  },
  connected: { en: "Connected", ar: "متصل" },
  notConnected: { en: "Not connected yet", ar: "غير متصل بعد" },
  missingEvents: { en: "Events still to select", ar: "أحداث لم تُختر بعد" },
  endpointStatus: { en: "YCloud reports this endpoint as", ar: "حالة نقطة الاستقبال في YCloud" },
  inboxHint: {
    en: "Replies typed in YCloud's own inbox are copied into the guest's conversation here.",
    ar: "تُنسخ الردود المكتوبة في صندوق YCloud إلى محادثة النزيل هنا.",
  },
} satisfies Strings;

export function YCloudConnection({ status }: { status: YCloudConnectionStatus }) {
  const { lang } = useLang();
  const { env, number, endpoint } = status;
  const webhookReady = env.webhookSecret && endpoint.found && endpoint.status === "active" && endpoint.missingEvents.length === 0;

  const rows: [string, boolean][] = [
    ["YCLOUD_API_KEY", true],
    ["YCLOUD_WHATSAPP_NUMBER", env.number],
    ["YCLOUD_WEBHOOK_SECRET", env.webhookSecret],
  ];

  return (
    <>
      <Card className="mb-6">
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{STR.step1[lang]}</CardTitle>
          <Badge variant={number.status === "CONNECTED" ? "green" : "gold"}>{number.status ?? STR.notConnected[lang]}</Badge>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <div>
            {rows.map(([label, ok]) => (
              <div key={label} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                <code className="text-xs text-maroon-700" dir="ltr">
                  {label}
                </code>
                <Badge variant={ok ? "green" : "red"}>{ok ? STR.set[lang] : STR.missing[lang]}</Badge>
              </div>
            ))}
            <p className="mt-3 text-xs text-maroon-400">{STR.envHint[lang]}</p>
          </div>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs font-bold uppercase tracking-wider text-maroon-500">{STR.number[lang]}</dt>
              <dd className="mt-1 text-maroon-800">
                {number.error ? (
                  <span className="text-crimson-700">{number.error}</span>
                ) : (
                  <span dir="ltr">
                    <strong>{number.display}</strong>
                    {number.verifiedName && ` · ${STR.name[lang]}: ${number.verifiedName}`}
                    {number.qualityRating && ` · ${STR.quality[lang]}: ${number.qualityRating}`}
                    {number.messagingLimit && ` · ${STR.limit[lang]}: ${number.messagingLimit}`}
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-bold uppercase tracking-wider text-maroon-500">{STR.account[lang]}</dt>
              <dd className="mt-1 text-maroon-800" dir="ltr">
                {number.wabaId ?? "—"}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card className="mb-6">
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{STR.step2[lang]}</CardTitle>
          <Badge variant={webhookReady ? "green" : "gold"}>{webhookReady ? STR.connected[lang] : STR.notConnected[lang]}</Badge>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-maroon-500">{STR.address[lang]}</p>
            <code className="mt-1 block break-all text-xs text-maroon-800" dir="ltr">
              {status.webhookUrl}
            </code>
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-maroon-500">{STR.events[lang]}</p>
            <ul className="mt-1 space-y-0.5 text-xs text-maroon-800" dir="ltr">
              {status.webhookEvents.map((e) => (
                <li key={e}>
                  <code>{e}</code>
                </li>
              ))}
            </ul>
          </div>
          {!env.webhookSecret && <p className="text-xs text-maroon-600">{STR.secretHint[lang]}</p>}
          {endpoint.error && <p className="text-xs text-crimson-700">{endpoint.error}</p>}
          {endpoint.found && endpoint.status !== "active" && (
            <p className="text-xs text-crimson-700">
              {STR.endpointStatus[lang]}: <span dir="ltr">{endpoint.status}</span>
            </p>
          )}
          {endpoint.found && endpoint.missingEvents.length > 0 && (
            <p className="text-xs text-crimson-700">
              {STR.missingEvents[lang]}: <span dir="ltr">{endpoint.missingEvents.join(", ")}</span>
            </p>
          )}
          <p className="text-xs text-maroon-400">{STR.inboxHint[lang]}</p>
        </CardContent>
      </Card>
    </>
  );
}
