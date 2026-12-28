import { GuidePage, guideMetadata } from "@/components/guest/guide-page";

// Rendered per request: prices and times come from the staff site.
export const dynamic = "force-dynamic";
export const generateMetadata = guideMetadata("things-to-do");

export default function Page({ params }: { params: { locale: string } }) {
  return <GuidePage slug="things-to-do" locale={params.locale} />;
}
