// "Evening invitation" shell for the emails guests receive (confirmation,
// pre-arrival, post-stay): maroon page, double gold frame, logo, hotel photo.
// It renders the same blocks as email-shell.ts, which stays the plain layout
// of the staff alert. Built for real mail apps: nested tables, inline styles,
// `bgcolor` next to every CSS background, no text on top of an image, and
// every size readable without the <style> block (Outlook, some Gmail views).
import { appOrigin } from "@/lib/app-url";
import type { Locale } from "../types";
import { escapeHtml, renderBlockText, stripInline, type Block, type EmailDocument } from "./email-shell";

const C = {
  page: "#3b171b",
  gold: "#c5a04f",
  goldLight: "#f3dfb4",
  goldDim: "#7d5a37",
  white: "#ffffff",
  text: "#f1e2d6",
  soft: "#d9bfb2",
  card: "#faf5ee",
  cardLine: "#eadfcb",
  ink: "#2e1215",
  cardMuted: "#7a5a5e",
  green: "#0a6b3a",
} as const;

/** Files in public/images/email — absolute, because mail apps load them from the website. */
export function emailImage(file: "logo.png" | "star.png" | "hotel.jpg" | "maroon.png" | "line-gold.png" | "line-soft.png"): string {
  return `${appOrigin()}/images/email/${file}`;
}

/** **bold** → <strong> in the given colour (escaped first), newlines → <br/>. */
function inline(value: string, strong?: string): string {
  const style = strong ? ` style="color:${strong};"` : "";
  return escapeHtml(value).replace(/\*\*(.+?)\*\*/g, `<strong${style}>$1</strong>`).replace(/\n/g, "<br/>");
}

function fontStack(locale: Locale): string {
  return locale === "ar"
    ? "'Tajawal','Segoe UI',Tahoma,Arial,sans-serif"
    : "'Nunito','Nunito Sans','Segoe UI',Tahoma,Arial,sans-serif";
}

/** Solid maroon that dark modes do not recolour: they invert `background-color` but leave gradients alone, so the light logo always has its dark ground. */
const GROUND = `background-color:${C.page};background-image:linear-gradient(${C.page},${C.page});`;

/**
 * Outlook's apps repaint every background colour in dark mode (the maroon came
 * out as #644345 on an iPhone) and mark what they touched with data-ogsb /
 * data-ogab. Images are left alone, so there the maroon is laid over the
 * repainted colour as an image. Only under those marks: Gmail's dark mode also
 * turns the light text dark, which on a maroon that stays put would be
 * unreadable. A style block of its own, since a client that rejects these
 * selectors may drop the whole block.
 */
function outlookDark(): string {
  const marks = ["data-ogsb", "data-ogab"];
  const selectors = marks.flatMap((m) => [`[${m}] .g-page`, `.g-page[${m}]`]).join(",");
  return `${selectors}{background-color:${C.page} !important;background-image:url("${emailImage("maroon.png")}") !important;background-repeat:repeat !important;}`;
}

const TABLE = `role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"`;

/** A rule drawn with an image: Outlook's dark mode recolours CSS borders and backgrounds, never images. */
function line(kind: "gold" | "soft", width: number): string {
  return `<img src="${emailImage(`line-${kind}.png`)}" width="${width}" height="1" alt="" style="display:block;width:100%;max-width:${width}px;height:1px;border:0;"/>`;
}

/** The hairline under a row, as a row of its own. */
function lineRow(): string {
  return `<tr><td colspan="2" style="padding:0;font-size:1px;line-height:1px;mso-line-height-rule:exactly;">${line("soft", 484)}</td></tr>`;
}

/** Arabic letters join, so tracking and capitals are for English labels only. */
function labelStyle(locale: Locale): string {
  return locale === "ar" ? "font-size:14px;font-weight:700;" : "font-size:11px;letter-spacing:1.4px;text-transform:uppercase;font-weight:700;";
}

function starDivider(margin: string): string {
  const rule = `<td width="100" style="width:100px;vertical-align:middle;font-size:1px;line-height:1px;">${line("gold", 100)}</td>`;
  return (
    `<table role="presentation" align="center" width="240" cellpadding="0" cellspacing="0" border="0" style="width:240px;margin:${margin};"><tr>${rule}` +
    `<td width="40" align="center" style="width:40px;vertical-align:middle;"><img src="${emailImage("star.png")}" width="14" height="14" alt="" style="display:block;width:14px;height:14px;border:0;margin:0 auto;"/></td>${rule}</tr></table>`
  );
}

function photo(locale: Locale): string {
  const alt = locale === "ar" ? "فندق سما في الجبل الأخضر" : "Sama Hotel in Jabal Al Akhdar";
  return (
    `<table ${TABLE} style="margin:0 0 22px;"><tr><td style="border:2px solid ${C.gold};padding:5px;">` +
    `<img src="${emailImage("hotel.jpg")}" width="484" alt="${alt}" style="display:block;width:100%;max-width:100%;height:auto;border:0;color:${C.goldLight};font-size:14px;"/></td></tr></table>`
  );
}

function renderBlock(block: Block, locale: Locale): string {
  const start = locale === "ar" ? "right" : "left";
  const end = locale === "ar" ? "left" : "right";
  const font = `font-family:${fontStack(locale)};`;
  switch (block.type) {
    case "heading":
      return (
        `<h1 class="g-h1" style="margin:20px 0 6px;${font}font-size:28px;line-height:1.25;font-weight:700;color:${C.goldLight};text-align:center;">${inline(block.text)}</h1>` +
        `<p style="margin:0 0 22px;${font}font-size:15px;line-height:1.6;color:${C.text};text-align:center;">${inline(block.sub ?? "", C.goldLight)}</p>` +
        photo(locale)
      );
    case "paragraph":
      return `<p style="margin:0 0 12px;${font}font-size:${block.muted ? 13 : 15}px;line-height:1.65;color:${block.muted ? C.soft : C.text};text-align:${start};">${inline(block.text, block.muted ? C.soft : C.goldLight)}</p>`;
    case "details": {
      const cell = "vertical-align:top;";
      const rows = block.rows
        .map(
          (r) =>
            `<tr><td style="padding:11px 0 9px;${cell}${font}${labelStyle(locale)}line-height:1.6;color:${C.gold};text-align:${start};white-space:nowrap;">${inline(r.label)}</td>` +
            `<td style="padding:9px 0;padding-${start}:12px;${cell}${font}font-size:15px;line-height:1.5;font-weight:700;color:${C.white};text-align:${end};">` +
            `${r.ltr ? `<span dir="ltr">${inline(r.value)}</span>` : inline(r.value)}` +
            (r.sub ? `<div style="${font}font-size:13px;line-height:1.5;font-weight:400;color:${C.soft};">${inline(r.sub)}</div>` : "") +
            `</td></tr>`
        )
        .map((row) => row + lineRow())
        .join("");
      return `<table ${TABLE} style="margin:0 0 24px;border-collapse:collapse;">${rows}</table>`;
    }
    case "items": {
      const rows = block.rows
        .map((r) => {
          const size = r.total ? "padding:12px 0 0;font-size:18px;font-weight:700;" : `padding:7px 0;font-size:14px;border-bottom:1px solid ${C.cardLine};`;
          const label = r.negative ? C.green : r.total ? C.page : C.cardMuted;
          const value = r.negative ? C.green : r.total ? C.page : C.ink;
          return (
            `<tr><td style="${size}${font}line-height:1.5;color:${label};text-align:${start};vertical-align:top;">${inline(r.label)}</td>` +
            `<td style="${size}padding-${start}:12px;${font}line-height:1.5;color:${value};text-align:${end};vertical-align:top;white-space:nowrap;"><span dir="ltr">${inline(r.value)}</span></td></tr>`
          );
        })
        .join("");
      const note = block.note
        ? `<p style="margin:10px 0 0;${font}font-size:13px;line-height:1.6;color:${C.cardMuted};text-align:${start};">${inline(block.note, C.page)}</p>`
        : "";
      return (
        `<table ${TABLE} style="margin:0 0 20px;border-collapse:separate;"><tr><td class="g-card" bgcolor="${C.card}" style="background-color:${C.card};border-radius:6px;padding:14px 18px 18px;">` +
        `<table ${TABLE} style="border-collapse:collapse;">${rows}</table>${note}</td></tr></table>`
      );
    }
    case "callout":
      return (
        `<table ${TABLE} style="margin:16px 0 20px;border-collapse:separate;"><tr><td class="g-card" bgcolor="${C.card}" style="background-color:${C.card};border-radius:6px;padding:16px 18px 18px;text-align:center;">` +
        `<div style="${font}font-size:18px;line-height:1.4;font-weight:700;color:${C.page};">${inline(block.title)}</div>` +
        (block.text ? `<div style="margin-top:4px;${font}font-size:14px;line-height:1.6;color:${C.cardMuted};">${inline(block.text, C.page)}</div>` : "") +
        `</td></tr></table>`
      );
    case "guide": {
      // The star replaces each item's emoji; the plain-text version keeps the emoji.
      const items = block.items
        .map(
          (it) =>
            `<tr><td width="26" style="width:26px;padding:16px 0 0;vertical-align:top;"><img src="${emailImage("star.png")}" width="12" height="12" alt="" style="display:block;width:12px;height:12px;border:0;"/></td>` +
            `<td style="padding:11px 0 13px;vertical-align:top;text-align:${start};">` +
            `<div style="${font}font-size:16px;line-height:1.4;font-weight:700;color:${C.goldLight};">${inline(it.title)}</div>` +
            `<div style="margin-top:3px;${font}font-size:14px;line-height:1.65;color:${C.text};">${inline(it.text, C.goldLight)}</div></td></tr>${lineRow()}`
        )
        .join("");
      return `<table ${TABLE} style="margin:4px 0 24px;border-collapse:collapse;">${items}</table>`;
    }
    case "buttons":
      return block.buttons
        .map((b) => {
          // The outlined button has no colour of its own, so the page shows through whatever a dark mode does.
          const bg = b.secondary ? "" : ` bgcolor="${C.gold}"`;
          const bgStyle = b.secondary ? "" : `background-color:${C.gold};`;
          const fg = b.secondary ? C.goldLight : C.page;
          return (
            `<table ${TABLE} style="margin:0 0 12px;border-collapse:separate;"><tr><td align="center"${bg} style="${bgStyle}border:2px solid ${C.gold};border-radius:999px;mso-padding-alt:12px 16px;text-align:center;">` +
            `<a href="${escapeHtml(b.url)}" style="display:block;padding:12px 16px;${font}font-size:15px;line-height:1.4;font-weight:700;color:${fg};text-decoration:none;"><span style="color:${fg};">${inline(b.label)}</span></a></td></tr></table>`
          );
        })
        .join("");
    case "divider":
      return `<table ${TABLE}><tr><td height="10" style="height:10px;line-height:10px;font-size:10px;">&nbsp;</td></tr></table>`;
    case "contacts": // rendered under the frame, see contactsFooter
      return "";
    case "small":
      return `<p style="margin:8px 0 0;${font}font-size:12px;line-height:1.6;color:${C.soft};text-align:${start};">${inline(block.text)}</p>`;
  }
}

/** "+96822507681" → "+968 2250 7681" with no-break spaces (Omani numbers only; others as stored). */
export function displayPhone(e164: string): string {
  const m = /^\+968(\d{4})(\d{4})$/.exec(e164.replace(/\s/g, ""));
  return m ? `+968\u00a0${m[1]}\u00a0${m[2]}` : e164;
}

function contactsFooter(block: Extract<Block, { type: "contacts" }>, locale: Locale): string {
  const link = `color:${C.goldLight};font-weight:700;text-decoration:none;`;
  const a = (href: string, label: string, ltr = false) =>
    `<a href="${escapeHtml(href)}"${ltr ? ' dir="ltr"' : ""} style="${link}white-space:nowrap;"><span style="color:${C.goldLight};">${escapeHtml(label)}</span></a>`;
  return [
    `<strong style="color:${C.gold};">${inline(block.title)}</strong>`,
    `${a(`tel:${block.phone}`, displayPhone(block.phone), true)} &nbsp;·&nbsp; ${a(`mailto:${block.email}`, block.email, true)}`,
    `${locale === "ar" ? "واتساب" : "WhatsApp"} ${a(block.whatsappUrl, displayPhone(block.whatsapp), true)}`,
    `${inline(block.address)}<br/>${a(block.mapsUrl, block.mapsLabel)}`,
  ].join("<br/>");
}

export function renderGuestEmail(doc: EmailDocument): { html: string; text: string } {
  const { locale } = doc;
  const dir = locale === "ar" ? "rtl" : "ltr";
  const font = `font-family:${fontStack(locale)};`;
  const contacts = doc.blocks.find((b): b is Extract<Block, { type: "contacts" }> => b.type === "contacts");
  const body = doc.blocks
    .map((b) => renderBlock(b, locale))
    .filter(Boolean)
    .join("\n");
  const family = locale === "ar" ? "Tajawal" : "Nunito";

  const html = `<!doctype html>
<html lang="${locale}" dir="${dir}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta name="x-apple-disable-message-reformatting"/>
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no"/>
<meta name="color-scheme" content="light dark"/>
<meta name="supported-color-schemes" content="light dark"/>
<title>${escapeHtml(doc.title)}</title>
<!--[if !mso]><!-->
<link href="https://fonts.googleapis.com/css2?family=${family}:wght@400;700&display=swap" rel="stylesheet"/>
<!--<![endif]-->
<!--[if mso]><style>table,td,div,p,a,h1,span,strong{font-family:Tahoma,Arial,sans-serif !important;}</style><![endif]-->
<style>
:root{color-scheme:light dark;supported-color-schemes:light dark;}
@media only screen and (max-width:480px){
.g-outer{padding:10px 8px 0 !important;}
.g-inner{padding:24px 16px 22px !important;}
.g-h1{font-size:23px !important;}
.g-card{padding-left:16px !important;padding-right:16px !important;}
}
</style>
<style>${outlookDark()}</style>
</head>
<body class="g-page" bgcolor="${C.page}" style="margin:0;padding:0;background-color:${C.page};" dir="${dir}">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.page};">${escapeHtml(doc.preheader)}</div>
<table class="g-page" ${TABLE} bgcolor="${C.page}" style="background-color:${C.page};" dir="${dir}">
<tr><td class="g-outer g-page" align="center" bgcolor="${C.page}" style="background-color:${C.page};padding:20px 10px 0;">
<!--[if mso]><table role="presentation" align="center" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td width="560"><![endif]-->
<table ${TABLE} style="width:100%;max-width:560px;margin:0 auto;">
<tr><td style="border:1px solid ${C.gold};border-radius:6px;padding:5px;">
<table ${TABLE} style="border-collapse:separate;">
<tr><td class="g-inner" style="border:1px solid ${C.goldDim};border-radius:4px;padding:28px 22px 26px;${font}color:${C.text};" dir="${dir}">
<table ${TABLE}><tr><td class="g-page" align="center" bgcolor="${C.page}" style="${GROUND}padding:6px 0 18px;text-align:center;"><img src="${emailImage("logo.png")}" width="150" alt="${locale === "ar" ? "فندق سما" : "Sama Hotel"}" style="display:block;width:150px;height:auto;border:0;margin:0 auto;${font}font-size:24px;font-weight:700;color:${C.goldLight};"/></td></tr></table>
${starDivider("0 auto")}
${body}
${starDivider("12px auto 0")}
</td></tr>
</table>
</td></tr>
<tr><td align="center" style="padding:24px 12px 30px;text-align:center;${font}font-size:13px;line-height:1.9;color:${C.soft};">
${contacts ? contactsFooter(contacts, locale) : ""}
<div style="margin-top:10px;${font}font-size:11px;line-height:1.7;color:${C.soft};">${doc.footer.map((l) => inline(l)).join("<br/>")}</div>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;

  const text = [...doc.blocks.flatMap(renderBlockText), "--", ...doc.footer.map(stripInline)]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { html, text };
}
