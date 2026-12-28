import { GuidePage, guideMetadata } from "@/components/guest/guide-page";

// Rendered per request: prices and times come from the staff site.
export const dynamic = "force-dynamic";
export const generateMetadata = guideMetadata("when-to-visit");

export default function Page({ params }: { params: { locale: string } }) {
  return <GuidePage slug="when-to-visit" locale={params.locale} />;
}
