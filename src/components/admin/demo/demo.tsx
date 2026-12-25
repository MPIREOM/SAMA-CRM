"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLang } from "@/components/providers/lang-provider";
import { DEFAULT_TAXES, addDays } from "@/lib/booking-engine/pricing";
import { RatesView } from "../rates/rates-view";
import { NewBookingForm } from "../reservations/new-booking-form";
import { TYPES, freeOf, today, todosOf, useDemo } from "./store";

export function PricesDemo() {
  const { lang, toggle } = useLang();
  const s = useDemo();
  const params = useSearchParams();
  const [tab, setTab] = useState<"prices" | "booking">("prices");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // The month buttons go to /rates?month=…, which is behind the sign-in: keep them inside the example.
  const [month, setMonth] = useState(params.get("month") ?? today.slice(0, 7));
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const b = (e.target as HTMLElement).closest("button[aria-label]");
      const l = b?.getAttribute("aria-label") ?? "";
      const step = ["Previous month", "الشهر السابق"].includes(l) ? -1 : ["Next month", "الشهر التالي"].includes(l) ? 1 : 0;
      if (!step) return;
      e.stopPropagation();
      e.preventDefault();
      setMonth((m) => {
        const [y, mo] = m.split("-").map(Number);
        const t = y * 12 + mo - 1 + step;
        return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
      });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  if (!mounted) return null;
  const free: Record<string, Record<string, number>> = {};
  for (const t of s.types) {
    free[t.id] = {};
    for (let d = `${month}-01`; d.slice(0, 7) === month; d = addDays(d, 1)) free[t.id][d] = freeOf(s, t, d);
  }
  const btn = (on: boolean) => `rounded-lg px-3 py-2 text-sm font-bold ${on ? "bg-maroon-800 text-white" : "border border-maroon-200 bg-white text-maroon-800"}`;
  return (
    <div className="min-h-screen bg-maroon-50/40 p-4 sm:p-6">
      <div className="mb-4 rounded-lg border border-gold-200 bg-gold-50 px-3 py-2 text-sm font-semibold text-gold-800">
        {lang === "ar" ? "مثال ببيانات تجريبية. لا يُحفظ شيء ولا يتغير الموقع." : "An example with made-up bookings. Nothing is saved and the website does not change."}
      </div>
      <div className="mb-6 flex flex-wrap gap-2">
        <button type="button" className={btn(tab === "prices")} onClick={() => setTab("prices")}>
          {lang === "ar" ? "الأسعار" : "Prices"}
        </button>
        <button type="button" className={btn(tab === "booking")} onClick={() => setTab("booking")}>
          {lang === "ar" ? "حجز جديد" : "New booking"}
        </button>
        <button type="button" className={btn(false)} onClick={toggle}>
          {lang === "ar" ? "English" : "العربية"}
        </button>
      </div>
      {tab === "prices" ? (
        <RatesView month={month} today={today} types={s.types} plans={s.plans} blocks={s.blocks} free={free} channels={s.channels} todos={todosOf(s)} taxes={DEFAULT_TAXES} />
      ) : (
        <NewBookingForm
          types={TYPES.map((t) => ({ ...t, max_adults: 2, max_children: 2, bed_options: [] }))}
          addons={[]}
          today={today}
          channels={s.channels.map((c) => c.name)}
          channelsReady
          initial={{ room_type_id: TYPES[2].id, room_id: "", check_in: addDays(today, 9), check_out: addDays(today, 11) }}
        />
      )}
    </div>
  );
}
