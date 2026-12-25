import type { Metadata } from "next";
import { PricesDemo } from "@/components/admin/demo/demo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Channel prices (example)", robots: { index: false, follow: false } };

export default function Page() {
  return <PricesDemo />;
}
