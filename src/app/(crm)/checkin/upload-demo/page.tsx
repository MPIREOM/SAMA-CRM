import type { Metadata } from "next";
import { muscatToday } from "@/lib/booking-engine/dates";
import { UploadDemo } from "./demo";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Upload guests (example)", robots: { index: false, follow: false } };

export default function Page() {
  return <UploadDemo today={muscatToday()} />;
}
