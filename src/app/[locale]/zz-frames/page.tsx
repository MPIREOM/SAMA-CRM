"use client";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
function Frames() {
  const q = useSearchParams();
  const list = (q.get("p") ?? "/en").split("|");
  const w = Number(q.get("w") ?? 390);
  const h = Number(q.get("h") ?? 844);
  const ys = (q.get("y") ?? "0").split("|").map(Number);
  const red = q.get("bare") ? "none" : "14px solid #221416";
  return (
    <div style={{ display: "flex", gap: 34, padding: 28, minHeight: "100vh", background: "#e3dbcc", justifyContent: "center", alignItems: "flex-start" }}>
      <style>{"vercel-live-feedback{display:none!important} #g-splash{display:none!important}"}</style>
      {list.map((p, i) => (
        <iframe
          key={i}
          src={p}
          onLoad={(e) => {
            const d = e.currentTarget.contentDocument;
            const win = e.currentTarget.contentWindow;
            if (!d || !win) return;
            const s = d.createElement("style");
            s.textContent = "html{scrollbar-width:none;scroll-behavior:auto!important}::-webkit-scrollbar{display:none}#g-splash{display:none!important}";
            d.head.appendChild(s);
            const y = ys[i] ?? 0;
            for (const t of [300, 1200, 2500]) win.setTimeout(() => win.scrollTo(0, y), t);
          }}
          style={{ width: w, height: h, flex: "none", border: red, borderRadius: q.get("bare") ? 0 : 44, boxSizing: "content-box", background: "#f7f3ec" }}
        />
      ))}
    </div>
  );
}
export default function P() {
  return <Suspense><Frames /></Suspense>;
}
