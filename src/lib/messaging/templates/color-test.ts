// TEMPORARY: one test email that paints the maroon in twelve ways, to see on a
// real phone which of them Outlook's dark mode leaves alone. It replaces the
// confirmation of ONE test booking only (the owner's own), so no guest can get
// it. Delete this file and its call in dispatch.ts once the answer is known.
import { appOrigin } from "@/lib/app-url";

export const COLOR_TEST_REFERENCE = "SAMA-26-GVJCK4";

export function isColorTest(reference: string, kind: string, channel: string): boolean {
  return reference === COLOR_TEST_REFERENCE && kind === "confirmation" && channel === "email";
}

const M = "#3b171b";
const FONT = "font-family:'Segoe UI',Tahoma,Arial,sans-serif;";

export function renderColorTest(): { subject: string; html: string; text: string } {
  const tile = `${appOrigin()}/images/email/maroon.png`;
  const baked = `${appOrigin()}/images/email/color-test-g.png`;
  const bg = `background-image:url('${tile}');background-repeat:repeat;`;
  // A real image in the true maroon: where the block is right, it cannot be seen.
  const chip = `<img src="${tile}" width="36" height="36" alt="" style="display:block;width:36px;height:36px;border:0;"/>`;
  const inner = (label: string, extra = "") =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="56" style="height:56px;padding:0 14px;${FONT}font-size:16px;color:#f3dfb4;"><strong style="color:#f3dfb4;">${label}</strong>&nbsp; Sama Hotel${extra}</td><td width="60" align="right" style="width:60px;padding:0 14px 0 0;">${chip}</td></tr></table>`;
  const row = (cell: string) => `<tr>${cell}</tr><tr><td height="8" style="height:8px;font-size:8px;line-height:8px;">&nbsp;</td></tr>`;
  const block = (label: string, o: { cls?: string; attr?: string; css?: string; extra?: string } = {}) =>
    row(
      `<td${o.cls ? ` class="${o.cls}"` : ""} bgcolor="${M}"${o.attr ?? ""} style="background-color:${M};${o.css ?? ""}">${inner(label, o.extra)}</td>`
    );
  // Shows itself when the style rule was read, even if the color did not hold.
  const read = (cls: string, what = "read") => `<span class="${cls}" style="display:none;color:#f3dfb4;">&nbsp;(${what})</span>`;
  const starts = ["#000000", "#1f0a0d", "#7a3a40", "#c9a0a4", "#f3e4e6"];

  const rows = [
    block("A"),
    block("B", { css: bg }),
    row(`<td background="${tile}" bgcolor="${M}">${inner("C")}</td>`),
    block("D", { css: `background-image:linear-gradient(${M},${M});` }),
    block("E", { css: `box-shadow:inset 0 0 0 400px ${M};` }),
    row(
      `<td bgcolor="${M}" style="background-color:${M};"><div style="max-height:0;position:relative;"><img src="${tile}" width="100%" height="56" alt="" style="display:block;width:100%;height:56px;border:0;"/></div><div style="position:relative;">${inner("F")}</div></td>`
    ),
    row(`<td bgcolor="${M}" style="background-color:${M};"><img src="${baked}" width="100%" alt="G Sama Hotel" style="display:block;width:100%;height:auto;border:0;"/></td>`),
    // H: the marks sit on what Outlook repainted, so the block needs a repainted parent (background and text).
    row(
      `<td bgcolor="${M}" style="background-color:${M};color:#222222;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="c-h" bgcolor="${M}" style="background-color:${M};">${inner("H", read("r-hb", "read 1") + read("r-hc", "read 2"))}</td></tr></table></td>`
    ),
    block("I", { cls: "c-i", extra: read("r-i") }),
    block("J", { cls: "c-j", extra: read("r-j") }),
    block("K", { cls: "c-k", extra: read("r-k") }),
    row(
      `<td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${starts
        .map(
          (c, i) =>
            `<td width="20%" height="56" align="center" bgcolor="${c}" style="width:20%;height:56px;background-color:${c};${FONT}font-size:14px;color:${i < 3 ? "#f3dfb4" : M};">L${i + 1}</td>`
        )
        .join("")}</tr></table></td>`
    ),
  ].join("\n");

  // One block per rule: a client that rejects one selector may drop its whole block.
  const paint = `background-color:${M} !important;background-image:url('${tile}') !important;`;
  const show = "display:inline !important;";
  const styles = [
    `[data-ogsb] .c-h{${paint}}[data-ogsb] .r-hb{${show}}`,
    `[data-ogsc] .c-h{${paint}}[data-ogsc] .r-hc{${show}}`,
    `td[data-ogsb].c-i{${paint}}td[data-ogsb] .r-i{${show}}`,
    `@media (prefers-color-scheme:dark){.c-j{${paint}}.r-j{${show}}}`,
    `.c-k{background-image:url('${tile}') !important;}.r-k{${show}}`,
  ]
    .map((s) => `<style>${s}</style>`)
    .join("\n");

  const html = `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta name="color-scheme" content="light dark"/>
<meta name="supported-color-schemes" content="light dark"/>
<title>Sama Hotel color test</title>
<style>:root{color-scheme:light dark;supported-color-schemes:light dark;}</style>
${styles}
</head>
<body style="margin:0;padding:0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:14px 8px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:560px;">
<tr><td style="padding:0 0 12px;${FONT}font-size:15px;line-height:1.5;color:#222222;">Each block has a small dark square on its right. In the blocks that work, you can't see the square.</td></tr>
${rows}
</table>
</td></tr></table>
</body>
</html>`;
  return {
    subject: "Color test: which blocks hide the square?",
    html,
    text: "This test only works in an app that shows pictures and colors.",
  };
}
