"use client";
import { useEffect, useState } from "react";

export function DemoLog() {
  const [text, setText] = useState("");
  useEffect(() => {
    const t = setInterval(() => {
      const sent = performance.getEntriesByType("resource").map((r) => r.name).filter((n) => /facebook\.(com|net)/.test(n));
      setText(`LOG\n${sessionStorage.getItem("demo-log") ?? ""}\nSENT\n${sent.join("\n")}\nCOOKIES\n${document.cookie}\nSCRIPT ${!!document.querySelector('script[src*="fbevents"]')}`);
    }, 500);
    return () => clearInterval(t);
  }, []);
  return <pre data-testid="demo-log" className="whitespace-pre-wrap break-all text-xs">{text}</pre>;
}
