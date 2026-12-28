import { GuidePage, guideMetadata } from "@/components/guest/guide-page";

// Rendered per request: prices and times come from the staff site.
export const dynamic = "force-dynamic";
export const generateMetadata = guideMetadata("getting-here");

export default function Page({ params }: { params: { locale: string } }) {
  return <GuidePage slug="getting-here" locale={params.locale} />;
}
