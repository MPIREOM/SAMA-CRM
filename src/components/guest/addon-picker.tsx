"use client";

import Image from "next/image";
import { useId } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { addonUnitKey, formatRate, n, type LocalizedAddon } from "./lib";
import { Stepper } from "./stepper";
import { ADDON_NOTE_MAX } from "./schemas";

// Inside the booking form's "Meals and extras" line: one hairline row per active add-on with a − / +
// quantity stepper and, once something is selected, a short note field
// (preferred day, arrival time …). The parent owns the state, re-quotes on
// change and sends the selection. With several rooms a meal is added to every
// room; the numbers under it take single rooms out again.

export interface AddonChoice {
  quantity: number;
  note: string;
  /** Rooms (from 0) that go without this meal; only for bookings of several rooms. */
  without?: number[];
}

/** The rooms that get this extra: a meal every room but those taken out, anything else the first room, for the whole booking. */
export function roomsWith(addon: Pick<LocalizedAddon, "kind">, choice: AddonChoice | undefined, roomCount: number): number[] {
  if (!choice || choice.quantity <= 0) return [];
  if (addon.kind !== "meal") return [0];
  return Array.from({ length: roomCount }, (_, i) => i).filter((i) => !choice.without?.includes(i));
}

export type AddonSelectionMap = Record<string, AddonChoice>;

export function AddonPicker({
  addons,
  nights,
  roomCount = 1,
  selection,
  onChange,
  errors,
}: {
  addons: LocalizedAddon[];
  /** Length of the stay: per-night add-ons (meals) are charged for every night. */
  nights: number;
  roomCount?: number;
  selection: AddonSelectionMap;
  onChange: (slug: string, choice: AddonChoice) => void;
  errors?: Record<string, string>;
}) {
  const t = useTranslations("addons");
  const tc = useTranslations("common");
  const tr = useTranslations("booking");
  const locale = useLocale();
  const uid = useId();
  if (addons.length === 0) return null;

  return (
    <section aria-label={t("pickerTitle")}>
      <p className="g-small">{t("pickerHint")}</p>
      <ul className="mt-5 border-b border-ink-line">
        {addons.map((addon) => {
          const choice = selection[addon.slug] ?? { quantity: 0, note: "" };
          const selected = choice.quantity > 0;
          const noteId = `${uid}-${addon.slug}-note`;
          const qtyId = `${uid}-${addon.slug}-qty`;
          const noteError = errors?.[addon.slug];
          const perNight = addon.unit === "per_night";
          const perRoom = addon.kind === "meal" && roomCount > 1;
          const inRooms = roomsWith(addon, choice, roomCount);
          const times = perRoom ? (selected ? inRooms.length : roomCount) : 1;
          const nightsText = tc("nights", { count: nights, n: n(nights) });
          const roomsText = perRoom ? `${tc("rooms", { count: times, n: n(times) })}${locale === "ar" ? "،" : ","} ` : "";
          const lineTotal = formatRate(addon.price * Math.max(1, choice.quantity) * (perNight ? nights : 1) * times);
          const toggleRoom = (i: number) => {
            const without = inRooms.includes(i) ? [...(choice.without ?? []), i] : (choice.without ?? []).filter((x) => x !== i);
            // The last room taken out takes the meal out.
            onChange(addon.slug, without.length >= roomCount ? { ...choice, quantity: 0, without: [] } : { ...choice, without });
          };
          // One per booking (a meal plan for the room): a single add / added button instead of a 0–1 stepper.
          const single = addon.maxQuantity === 1;
          return (
            <li key={addon.slug} className="relative border-t border-ink-line py-6">
              {/* A gold bar draws in the margin once something is picked; the row itself never reflows. */}
              <span aria-hidden="true" className={cn("g-select-bar", selected && "is-on")} />
              <div className="flex gap-5">
                <div className="g-frame hidden h-20 w-24 rounded-[14px] shrink-0 sm:block">
                  <Image src={addon.image} alt="" fill sizes="96px" className={cn("object-cover transition-[filter] duration-600", !selected && "saturate-[0.85]")} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                    <p id={`${uid}-${addon.slug}-name`} className="g-h4">
                      {addon.name}
                    </p>
                    <p className="shrink-0 whitespace-nowrap">
                      <span className="g-price text-lg">{tc("omrAmount", { amount: formatRate(addon.price) })}</span>{" "}
                      <span className="g-small">{t(`unit.${addonUnitKey(addon.unit, addon.kind)}`)}</span>
                      {addon.taxable && <span className="g-small block text-start">{t("beforeTaxes")}</span>}
                    </p>
                  </div>
                  {addon.tagline && <p className="g-body mt-2">{addon.tagline}</p>}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                    <p className="g-small" aria-live="polite">
                      {perNight && (single || selected) ? (
                        <span className={cn("tabular-nums", selected && "text-ink")}>
                          {t("lineTotalNights", { nights: `${roomsText}${choice.quantity > 1 ? `${n(choice.quantity)} × ${nightsText}` : nightsText}`, amount: lineTotal })}
                        </span>
                      ) : selected ? (
                        <span className="text-ink tabular-nums">
                          {t("lineTotal", { qty: n(choice.quantity), amount: lineTotal })}
                        </span>
                      ) : (
                        t("maxQuantity", { n: n(addon.maxQuantity) })
                      )}
                    </p>
                    {single ? (
                      <button
                        type="button"
                        aria-pressed={selected}
                        aria-label={t("toggle", { name: addon.name })}
                        onClick={() => onChange(addon.slug, { ...choice, quantity: selected ? 0 : 1, without: [] })}
                        className="g-toggle"
                      >
                        {selected ? <Check className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" /> : <Plus className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />}
                        {selected ? t("added") : t("add")}
                      </button>
                    ) : (
                      <Stepper
                        id={qtyId}
                        labelledBy={`${uid}-${addon.slug}-name`}
                        value={choice.quantity}
                        min={0}
                        max={addon.maxQuantity}
                        onChange={(quantity) => onChange(addon.slug, { ...choice, quantity })}
                        labels={{ less: t("decrease", { name: addon.name }), more: t("increase", { name: addon.name }), value: t("quantityLabel", { name: addon.name }) }}
                      />
                    )}
                  </div>

                  {perRoom && selected && (
                    <div className="g-enter mt-4 flex flex-wrap items-center gap-2" role="group" aria-label={tr("mealRooms", { name: addon.name })}>
                      {Array.from({ length: roomCount }, (_, i) => (
                        <button key={i} type="button" aria-pressed={inRooms.includes(i)} onClick={() => toggleRoom(i)} className="g-toggle g-toggle-sm">
                          {tr("roomNo", { n: n(i + 1) })}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* The note field unfolds (.g-collapse) once something is picked; closed, it is out of the tab order.
                      The 4px inset keeps the input's focus ring clear of the clipping wrapper. */}
                  {addon.requiresNote && (
                    <div className={cn("g-collapse -mx-1", selected && "is-open")}>
                      <div className="px-1 pb-1">
                        <div className="mt-5">
                          <label htmlFor={noteId} className="g-label">
                            {t("noteLabel")}
                          </label>
                          <input
                            id={noteId}
                            type="text"
                            maxLength={ADDON_NOTE_MAX}
                            value={choice.note}
                            onChange={(e) => onChange(addon.slug, { ...choice, note: e.target.value })}
                            autoComplete="off"
                            aria-describedby={`${noteId}-hint`}
                            aria-invalid={!!noteError}
                            className="g-input"
                          />
                          {noteError ? (
                            <p className="g-error" role="alert">
                              {noteError}
                            </p>
                          ) : (
                            <p id={`${noteId}-hint`} className="g-hint">
                              {addon.noteHint || t("noteHint")}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="g-small mt-4 text-xs">{t("pickerFootnote")}</p>
    </section>
  );
}
