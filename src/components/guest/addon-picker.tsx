"use client";

import Image from "next/image";
import { useId } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BedSingle, Check, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { EXTRA_BED_SLUG, isPerRoom } from "@/lib/booking-engine/extra-bed";
import { TRANSFER_NOT_INCLUDED, transferWay, type TransferWay } from "@/lib/booking-engine/transfers";
import { TRANSFER_DOWN_SLUG, TRANSFER_UP_SLUG, addonUnitKey, formatRate, n, type LocalizedAddon } from "./lib";
import { Stepper } from "./stepper";
import { ADDON_NOTE_MAX } from "./schemas";

// Inside the booking form's "Meals and extras" line: one hairline row per active add-on with a − / +
// quantity stepper and, once something is selected, a short note field
// (preferred day, arrival time …). The parent owns the state, re-quotes on
// change and sends the selection. With several rooms a meal is added to every
// room; the numbers under it take single rooms out again. Extra beds are counted room by room. The 4WD car is one row
// for its two add-ons: one way up, one way down or both ways, each with its price.

export interface AddonChoice {
  quantity: number;
  note: string;
  /** Rooms (from 0) that go without this meal; only for bookings of several rooms. */
  without?: number[];
  /** Extra beds of each room, in order; `quantity` is then their sum. */
  counts?: number[];
}

/** The rooms that get this extra: a meal every room but those taken out, anything else the first room, for the whole booking. */
export function roomsWith(addon: Pick<LocalizedAddon, "kind" | "unit">, choice: AddonChoice | undefined, roomCount: number): number[] {
  if (!choice || choice.quantity <= 0) return [];
  if (!isPerRoom(addon)) return [0];
  return Array.from({ length: roomCount }, (_, i) => i).filter((i) => !choice.without?.includes(i));
}

/** How many of this extra room `room` (from 0) gets: what is priced and booked for it. */
export function quantityIn(addon: Pick<LocalizedAddon, "slug" | "kind" | "unit">, choice: AddonChoice | undefined, room: number, roomCount: number): number {
  if (addon.slug === EXTRA_BED_SLUG) return choice?.counts?.[room] ?? 0;
  return roomsWith(addon, choice, roomCount).includes(room) ? (choice?.quantity ?? 0) : 0;
}

export const countsChoice = (choice: AddonChoice, counts: number[]): AddonChoice => ({ ...choice, counts, quantity: counts.reduce((s, c) => s + c, 0) });

export type AddonSelectionMap = Record<string, AddonChoice>;

export function AddonPicker({
  addons,
  nights,
  roomNames,
  selection,
  onChange,
  errors,
  included = {},
}: {
  addons: LocalizedAddon[];
  /** Length of the stay: per-night add-ons (meals, extra bed) are charged for every night. */
  nights: number;
  /** The rooms of the booking, in order. */
  roomNames: string[];
  selection: AddonSelectionMap;
  onChange: (slug: string, choice: AddonChoice) => void;
  errors?: Record<string, string>;
  /** Meals an offer already includes: by slug, the rooms (from 0) that have them. They are said, not sold. */
  included?: Record<string, number[]>;
}) {
  const t = useTranslations("addons");
  const tc = useTranslations("common");
  const tr = useTranslations("booking");
  const locale = useLocale();
  const uid = useId();
  const roomCount = roomNames.length;
  if (addons.length === 0) return null;
  const up = addons.find((a) => a.slug === TRANSFER_UP_SLUG);
  const down = addons.find((a) => a.slug === TRANSFER_DOWN_SLUG);

  return (
    <section aria-label={t("pickerTitle")}>
      <p className="g-small">{t("pickerHint")}</p>
      <ul className="mt-5 border-b border-ink-line">
        {addons.map((addon) => {
          if (up && down && transferWay(addon.slug)) {
            // One row, where the first of the two stands.
            return addon === addons.find((a) => transferWay(a.slug)) ? <CarRow key="car" up={up} down={down} selection={selection} onChange={onChange} errors={errors} /> : null;
          }
          const choice = selection[addon.slug] ?? { quantity: 0, note: "" };
          const bed = addon.slug === EXTRA_BED_SLUG;
          const setBeds = (room: number, count: number) => onChange(addon.slug, countsChoice(choice, roomNames.map((_, i) => (i === room ? count : quantityIn(addon, choice, i, roomCount)))));
          const selected = choice.quantity > 0;
          const noteId = `${uid}-${addon.slug}-note`;
          const qtyId = `${uid}-${addon.slug}-qty`;
          const noteError = errors?.[addon.slug];
          const perNight = addon.unit === "per_night";
          const perRoom = isPerRoom(addon) && !bed && roomCount > 1;
          const has = included[addon.slug] ?? [];
          const payable = Array.from({ length: roomCount }, (_, i) => i).filter((i) => !has.includes(i));
          const inRooms = roomsWith(addon, choice, roomCount).filter((i) => payable.includes(i));
          const times = perRoom ? (selected ? inRooms.length : payable.length) : 1;
          const nightsText = tc("nights", { count: nights, n: n(nights) });
          if (payable.length === 0) {
            return (
              <li key={addon.slug} className="relative border-t border-ink-line py-6" data-testid="addon-included">
                <span aria-hidden="true" className="g-select-bar is-on" />
                <div className="flex gap-5">
                  <div className="g-frame hidden h-20 w-24 rounded-[14px] shrink-0 sm:block">
                    <Image src={addon.image} alt="" fill sizes="96px" className="object-cover" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="g-h4">{addon.name}</p>
                    {addon.tagline && <p className="g-body mt-2">{addon.tagline}</p>}
                    <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-jabal-700">
                      <Check className="h-5 w-5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
                      {t("includedOffer")} · {nightsText}
                    </p>
                  </div>
                </div>
              </li>
            );
          }
          const roomsText = perRoom ? `${tc("rooms", { count: times, n: n(times) })}${locale === "ar" ? "،" : ","} ` : "";
          const lineTotal = formatRate(addon.price * Math.max(1, choice.quantity) * (perNight ? nights : 1) * times);
          const toggleRoom = (i: number) => {
            const without = inRooms.includes(i) ? [...(choice.without ?? []), i] : (choice.without ?? []).filter((x) => x !== i);
            // The last room taken out takes the extra out.
            onChange(addon.slug, payable.every((x) => without.includes(x)) ? { ...choice, quantity: 0, without: [] } : { ...choice, without });
          };
          // One per room (a meal plan): a single add / added button instead of a 0–1 stepper.
          const single = addon.maxQuantity === 1 && !bed;
          return (
            <li key={addon.slug} className="relative border-t border-ink-line py-6">
              {/* A gold bar draws in the margin once something is picked; the row itself never reflows. */}
              <span aria-hidden="true" className={cn("g-select-bar", selected && "is-on")} />
              <div className="flex gap-5">
                <div className="g-frame hidden h-20 w-24 rounded-[14px] shrink-0 sm:block">
                  {addon.image ? (
                    <Image src={addon.image} alt="" fill sizes="96px" className={cn("object-cover transition-[filter] duration-600", !selected && "saturate-[0.85]")} />
                  ) : (
                    // No photo of it: a drawing says what it is without showing a bed guests won't get.
                    <span className="flex h-full w-full items-center justify-center text-gold-700">
                      <BedSingle className="h-9 w-9" strokeWidth={1.2} aria-hidden="true" />
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                    <p id={`${uid}-${addon.slug}-name`} className="g-h4">
                      {addon.name}
                    </p>
                    <p className="shrink-0 whitespace-nowrap">
                      <span className="g-price text-lg">{tc("omrAmount", { amount: formatRate(addon.price) })}</span>{" "}
                      <span className="g-small">{t(`unit.${addonUnitKey(addon.unit, addon.kind, addon.slug)}`)}</span>
                      {addon.taxable && <span className="g-small block text-start">{t("beforeTaxes")}</span>}
                    </p>
                  </div>
                  {addon.tagline && <p className="g-body mt-2">{addon.tagline}</p>}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                    <p className="g-small" aria-live="polite">
                      {perNight && (single || selected) ? (
                        <span className={cn("tabular-nums", selected && "text-ink")}>
                          {t("lineTotalNights", { nights: bed ? t("bedsNights", { count: choice.quantity, n: n(choice.quantity), nights: nightsText }) : `${roomsText}${choice.quantity > 1 ? `${n(choice.quantity)} × ${nightsText}` : nightsText}`, amount: lineTotal })}
                        </span>
                      ) : selected ? (
                        <span className="text-ink tabular-nums">
                          {t("lineTotal", { qty: n(choice.quantity), amount: lineTotal })}
                        </span>
                      ) : (
                        t(isPerRoom(addon) ? "maxQuantityRoom" : "maxQuantity", { n: n(addon.maxQuantity) })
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
                    ) : bed && roomCount > 1 ? null : (
                      <Stepper
                        id={qtyId}
                        labelledBy={`${uid}-${addon.slug}-name`}
                        value={choice.quantity}
                        min={0}
                        max={addon.maxQuantity}
                        onChange={(quantity) => (bed ? setBeds(0, quantity) : onChange(addon.slug, { ...choice, quantity }))}
                        labels={{ less: t("decrease", { name: addon.name }), more: t("increase", { name: addon.name }), value: t("quantityLabel", { name: addon.name }) }}
                      />
                    )}
                  </div>

                  {bed && roomCount > 1 && (
                    <ul className="mt-3 space-y-3">
                      {roomNames.map((name, i) => {
                        const room = tr("roomNo", { n: n(i + 1) });
                        const forRoom = `${addon.name}, ${room}`;
                        return (
                          <li key={i} className="flex items-center justify-between gap-4">
                            <p className="min-w-0 text-sm text-ink">
                              <span className="font-semibold">{room}</span>
                              <span className="g-small block">{name}</span>
                            </p>
                            <Stepper
                              value={quantityIn(addon, choice, i, roomCount)}
                              min={0}
                              max={addon.maxQuantity}
                              onChange={(count) => setBeds(i, count)}
                              labels={{ less: t("decrease", { name: forRoom }), more: t("increase", { name: forRoom }), value: t("quantityLabel", { name: forRoom }) }}
                            />
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {has.length > 0 && (
                    <p className="mt-3 text-sm font-semibold text-jabal-700">
                      {has.map((i) => tr("roomNo", { n: n(i + 1) })).join(locale === "ar" ? "، " : ", ")}: {t("includedOffer")}
                    </p>
                  )}

                  {perRoom && selected && (
                    <div className="g-enter mt-4 flex flex-wrap items-center gap-2" role="group" aria-label={tr("mealRooms", { name: addon.name })}>
                      {payable.map((i) => (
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

const WAYS: TransferWay[] = ["both", "up", "down"];

/** The 4WD car: the way first, then how many cars, then what we should know about each drive. */
function CarRow({
  up,
  down,
  selection,
  onChange,
  errors,
}: {
  up: LocalizedAddon;
  down: LocalizedAddon;
  selection: AddonSelectionMap;
  onChange: (slug: string, choice: AddonChoice) => void;
  errors?: Record<string, string>;
}) {
  const t = useTranslations("addons");
  const tc = useTranslations("common");
  const locale = useLocale() === "ar" ? "ar" : "en";
  const uid = useId();
  const upChoice = selection[up.slug] ?? { quantity: 0, note: "" };
  const downChoice = selection[down.slug] ?? { quantity: 0, note: "" };
  const way: TransferWay | null = upChoice.quantity > 0 ? (downChoice.quantity > 0 ? "both" : "up") : downChoice.quantity > 0 ? "down" : null;
  const cars = Math.max(upChoice.quantity, downChoice.quantity);
  const most = Math.min(up.maxQuantity, down.maxQuantity);
  const priceOf = (w: TransferWay) => (w === "down" ? 0 : up.price) + (w === "up" ? 0 : down.price);
  const set = (next: TransferWay | null, count: number) => {
    onChange(up.slug, { ...upChoice, quantity: next && next !== "down" ? count : 0 });
    onChange(down.slug, { ...downChoice, quantity: next && next !== "up" ? count : 0 });
  };
  const drives = [
    { addon: up, choice: upChoice, label: t("car.noteUp") },
    { addon: down, choice: downChoice, label: t("car.noteDown") },
  ];

  return (
    <li className="relative border-t border-ink-line py-6">
      <span aria-hidden="true" className={cn("g-select-bar", way && "is-on")} />
      <div className="flex gap-5">
        <div className="g-frame hidden h-20 w-24 rounded-[14px] shrink-0 sm:block">
          <Image src={up.image} alt="" fill sizes="96px" className={cn("object-cover transition-[filter] duration-600", !way && "saturate-[0.85]")} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <p id={`${uid}-name`} className="g-h4">
              {t("car.title")}
            </p>
            <p className="g-small shrink-0">
              {t("unit.per_car")}
              {up.taxable && `${locale === "ar" ? "،" : ","} ${t("beforeTaxes")}`}
            </p>
          </div>
          <p className="g-body mt-2">{t("car.body")}</p>

          <div className="mt-4 grid gap-2.5" role="group" aria-label={t("car.choose")}>
            {WAYS.map((w) => (
              // A second press takes the car out again.
              <button key={w} type="button" aria-pressed={way === w} onClick={() => set(way === w ? null : w, Math.max(1, cars))} className="g-toggle g-toggle-sm w-full !justify-between gap-4 text-start">
                <span className="flex items-center gap-2">
                  {way === w && <Check className="h-5 w-5 shrink-0" strokeWidth={2.2} aria-hidden="true" />}
                  {t(`car.${w}`)}
                </span>
                <span className="shrink-0 whitespace-nowrap tabular-nums">{tc("omrAmount", { amount: formatRate(priceOf(w)) })}</span>
              </button>
            ))}
          </div>

          <div aria-live="polite">
            {(way === "up" || way === "down") && <p className="g-enter mt-3 text-sm font-semibold leading-relaxed text-ink">{TRANSFER_NOT_INCLUDED[way][locale]}</p>}
          </div>

          {way && (
            <div className="g-enter mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              <p className="g-small text-ink tabular-nums">
                <span id={`${uid}-cars`}>{t("car.cars")}</span>
                {cars > 1 && ` · ${tc("omrAmount", { amount: formatRate(priceOf(way) * cars) })}`}
              </p>
              <Stepper
                id={`${uid}-qty`}
                labelledBy={`${uid}-cars`}
                value={cars}
                min={1}
                max={most}
                onChange={(count) => set(way, count)}
                labels={{ less: t("car.fewer"), more: t("car.more"), value: t("car.cars") }}
              />
            </div>
          )}

          {drives.map(({ addon, choice, label }) => {
            const id = `${uid}-${addon.slug}-note`;
            const error = errors?.[addon.slug];
            return (
              addon.requiresNote && (
                <div key={addon.slug} className={cn("g-collapse -mx-1", choice.quantity > 0 && "is-open")}>
                  <div className="px-1 pb-1">
                    <div className="mt-5">
                      <label htmlFor={id} className="g-label">
                        {label}
                      </label>
                      <input
                        id={id}
                        type="text"
                        maxLength={ADDON_NOTE_MAX}
                        value={choice.note}
                        onChange={(e) => onChange(addon.slug, { ...choice, note: e.target.value })}
                        autoComplete="off"
                        aria-describedby={`${id}-hint`}
                        aria-invalid={!!error}
                        className="g-input"
                      />
                      {error ? (
                        <p className="g-error" role="alert">
                          {error}
                        </p>
                      ) : (
                        <p id={`${id}-hint`} className="g-hint">
                          {addon.noteHint || t("noteHint")}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )
            );
          })}
        </div>
      </div>
    </li>
  );
}
