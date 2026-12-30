import { purchaseOf } from "@/lib/meta/pixel";
import { metaEventId } from "@/lib/meta/event-id";
import { MetaPurchase } from "@/components/guest/meta-purchase";
import { DemoLog } from "./log";

// PREVIEW ONLY, never merge: a made-up booking of one room, OMR 160, and what would go to Meta.
export const dynamic = "force-dynamic";
export default function Page({ params, searchParams }: { params: { locale: string }; searchParams: { book?: string } }) {
  const row = { source: "website", status: "confirmed", created_at: new Date().toISOString(), total_omr: 160 };
  const p = searchParams.book ? purchaseOf([row], metaEventId("DEMO-1"), Date.now()) : null;
  return (
    <div className="g-page g-container pb-24">
      <h1 className="g-h2">Meta test</h1>
      {p && <MetaPurchase purchase={p} locale={params.locale} />}
      <DemoLog />
    </div>
  );
}
