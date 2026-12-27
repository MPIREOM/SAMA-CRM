import { setRequestLocale } from "next-intl/server";
import { BookingAddons } from "@/components/guest/booking-addons";
import type { BookingAddonRow } from "@/components/guest/lib";
import { getAddons } from "@/lib/bk/catalogue";
export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: { locale: string } }) {
  setRequestLocale(params.locale);
  const bed = (await getAddons()).find((a) => a.slug === "extra-bed")!;
  const row = (id: string, status = "requested") => ({ id, booking_id: id, addon_id: "zz", quantity: id === "c" ? 1 : 2, unit_price_omr: 10, total_omr: id === "c" ? 20 : 40, taxable: true, note: null, status, addon: bed }) as unknown as BookingAddonRow;
  const locale = params.locale === "ar" ? "ar" : "en";
  return (
    <div className="g-page g-container space-y-8">
      <BookingAddons locale={locale} rooms={[{ addons: [row("a")], nights: 2, group_no: 1 }]} />
      <BookingAddons locale={locale} rooms={[{ addons: [row("b")], nights: 2, group_no: 1 }, { addons: [], nights: 2, group_no: 2 }, { addons: [row("c")], nights: 2, group_no: 3 }]} />
    </div>
  );
}
