"use client";

import { useId, useState, type MouseEvent, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Locale } from "@/i18n/routing";
import { formatLongDate } from "@/lib/booking-engine/dates";
import { EMPTY_GROUP_REQUEST, GROUP_KINDS, GROUP_NEEDS, groupRequestErrors, groupRequestText, type GroupError, type GroupNeed, type GroupRequest } from "./group-request";
import { waLink } from "./lib";

// The request form on the groups page. It saves nothing: the two buttons open
// WhatsApp or the visitor's email with the request already written, and the
// visitor presses send there.

export function GroupRequestForm({ whatsapp, email }: { whatsapp: string; email: string }) {
  const t = useTranslations("groups.form");
  const tm = useTranslations("groups.message");
  const locale = useLocale() as Locale;
  const uid = useId();
  const [request, setRequest] = useState<GroupRequest>(EMPTY_GROUP_REQUEST);
  const [tried, setTried] = useState(false);

  const errors = tried ? groupRequestErrors(request) : [];
  const wrong = (e: GroupError) => errors.includes(e);
  const set = <K extends keyof GroupRequest>(key: K, value: GroupRequest[K]) => setRequest((r) => ({ ...r, [key]: value }));
  const toggle = (need: GroupNeed) => set("needs", GROUP_NEEDS.filter((x) => (x === need) !== request.needs.includes(x)));
  const digits = (value: string) => value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g, "").slice(0, 3);

  const text = groupRequestText(request, (key, values) => tm(key as Parameters<typeof tm>[0], values), (iso) => formatLongDate(iso, locale));
  const mail = `mailto:${email}?subject=${encodeURIComponent(tm("subject"))}&body=${encodeURIComponent(text.replace(/\n/g, "\r\n"))}`;

  const check = (e: MouseEvent) => {
    const found = groupRequestErrors(request);
    setTried(true);
    if (found.length === 0) return;
    e.preventDefault();
    const first = { name: "name", size: "people", dates: "to" }[found[0]];
    document.getElementById(`${uid}-${first}`)?.focus();
  };

  return (
    <form onSubmit={(e) => e.preventDefault()} noValidate className="grid gap-7">
      <fieldset>
        <legend className="g-label">{t("kind")}</legend>
        <div className="grid gap-1 sm:grid-cols-3 sm:gap-3">
          {GROUP_KINDS.map((kind) => (
            <label key={kind} className="g-tap flex min-h-[46px] cursor-pointer items-center gap-3.5">
              <input type="radio" name="kind" value={kind} checked={request.kind === kind} onChange={() => set("kind", kind)} className="g-check" />
              <span className="text-base leading-snug">{tm(`kinds.${kind}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-7 sm:grid-cols-2 sm:gap-5">
        <Field id={`${uid}-name`} label={t("name")} error={wrong("name") ? t("errorName") : undefined}>
          <input id={`${uid}-name`} name="name" type="text" autoComplete="name" maxLength={80} value={request.name} onChange={(e) => set("name", e.target.value)} aria-invalid={wrong("name")} aria-describedby={wrong("name") ? `${uid}-name-error` : undefined} className="g-input" />
        </Field>
        <Field id={`${uid}-organisation`} label={t("organisation")}>
          <input id={`${uid}-organisation`} name="organisation" type="text" autoComplete="organization" maxLength={120} value={request.organisation} onChange={(e) => set("organisation", e.target.value)} className="g-input" />
        </Field>
        <Field id={`${uid}-from`} label={t("from")}>
          <input id={`${uid}-from`} name="from" type="date" value={request.from} onChange={(e) => set("from", e.target.value)} className="g-input appearance-none text-start" />
        </Field>
        <Field id={`${uid}-to`} label={t("to")} error={wrong("dates") ? t("errorDates") : undefined}>
          <input id={`${uid}-to`} name="to" type="date" min={request.from || undefined} value={request.to} onChange={(e) => set("to", e.target.value)} aria-invalid={wrong("dates")} aria-describedby={wrong("dates") ? `${uid}-to-error` : undefined} className="g-input appearance-none text-start" />
        </Field>
        <Field id={`${uid}-people`} label={t("people")} error={wrong("size") ? t("errorSize") : undefined}>
          <input id={`${uid}-people`} name="people" type="text" inputMode="numeric" value={request.people} onChange={(e) => set("people", digits(e.target.value))} aria-invalid={wrong("size")} aria-describedby={wrong("size") ? `${uid}-people-error` : undefined} className="g-input" />
        </Field>
        <Field id={`${uid}-rooms`} label={t("rooms")}>
          <input id={`${uid}-rooms`} name="rooms" type="text" inputMode="numeric" value={request.rooms} onChange={(e) => set("rooms", digits(e.target.value))} className="g-input" />
        </Field>
      </div>

      <fieldset>
        <legend className="g-label">{t("needs")}</legend>
        <div className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
          {GROUP_NEEDS.map((need) => (
            <label key={need} className="g-tap flex min-h-[46px] cursor-pointer items-center gap-3.5">
              <input type="checkbox" name="needs" value={need} checked={request.needs.includes(need)} onChange={() => toggle(need)} className="g-check" />
              <span className="text-base leading-snug">{t(`needLabels.${need}`)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <Field id={`${uid}-notes`} label={t("notes")}>
        <textarea id={`${uid}-notes`} name="notes" rows={3} maxLength={600} value={request.notes} onChange={(e) => set("notes", e.target.value)} className="g-textarea" />
      </Field>

      <div data-keep-clear>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <a href={waLink(whatsapp, text)} target="_blank" rel="noopener noreferrer" onClick={check} className="g-btn-primary w-full sm:w-auto">
            {t("whatsappCta")}
          </a>
          <a href={mail} onClick={check} className="g-btn-outline w-full sm:w-auto">
            {t("emailCta")}
          </a>
        </div>
        <p className="g-small mt-4 max-w-xl">{t("sendNote")}</p>
      </div>
    </form>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="g-label">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="g-error">
          {error}
        </p>
      )}
    </div>
  );
}
