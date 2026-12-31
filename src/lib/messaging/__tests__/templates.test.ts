import { describe, expect, it } from "vitest";
import {
  buildMessage,
  confirmationParams,
  DEFAULT_TEMPLATE_NAMES,
  renderPreview,
  sampleContext,
  SAMPLE_SETTINGS,
  TEMPLATE_PARAM_COUNT,
  WHATSAPP_BODIES,
} from "../templates";
import type { Locale, MessageKind } from "../types";
import { KIND_CHANNELS, MESSAGE_KINDS } from "../types";
import type { EmailMessage, TemplateContext } from "../types";

const LOCALES: Locale[] = ["en", "ar"];
/** Kinds that also go by email. */
const EMAIL_KINDS = MESSAGE_KINDS.filter((k) => KIND_CHANNELS[k].includes("email"));
function mail(kind: MessageKind, ctx: TemplateContext, locale: Locale): EmailMessage {
  const { email } = buildMessage(kind, ctx, locale);
  if (!email) throw new Error(`${kind} has no email`);
  return email;
}
const ARABIC_INDIC = /[٠-٩۰-۹]/;

function withReviews(google: string, tripadvisor: string) {
  return { ...SAMPLE_SETTINGS, reviews: { ...SAMPLE_SETTINGS.reviews, google, tripadvisor } };
}

describe("WhatsApp template parameters", () => {
  for (const kind of MESSAGE_KINDS) {
    for (const locale of LOCALES) {
      it(`${kind} (${locale}) has exactly ${TEMPLATE_PARAM_COUNT[kind]} params, no newlines, Latin digits`, () => {
        const { whatsapp } = buildMessage(kind, sampleContext(locale), locale);
        expect(whatsapp.templateName).toBe(DEFAULT_TEMPLATE_NAMES[kind]);
        expect(whatsapp.langCode).toBe(locale);
        expect(whatsapp.params).toHaveLength(TEMPLATE_PARAM_COUNT[kind]);
        for (const p of whatsapp.params) {
          expect(p.length).toBeGreaterThan(0);
          expect(p).not.toMatch(/[\n\r\t]/);
          expect(p).not.toMatch(/ {4,}/);
          expect(p).not.toMatch(ARABIC_INDIC);
        }
        // The body has as many placeholders as we pass params.
        const placeholders = WHATSAPP_BODIES[kind][locale].match(/\{\{\d+\}\}/g) ?? [];
        expect(new Set(placeholders).size).toBe(TEMPLATE_PARAM_COUNT[kind]);
        expect(whatsapp.body).not.toMatch(/\{\{\d+\}\}/);
      });
    }
  }

  it("confirmation params are in the contractual order (name, ref, room, in, out, nights, total, location)", () => {
    const ctx = sampleContext("en");
    const { whatsapp } = buildMessage("confirmation", ctx, "en");
    expect(whatsapp.params).toEqual([
      "Ahmed Al Nabhani",
      "SAMA-26-K7P3QX",
      "Deluxe Room, Mountain & Sunset View, Twin beds + 4WD car, one way up to the hotel",
      "Thu, 17 Sep 2026",
      "Sat, 19 Sep 2026",
      "2",
      "180",
      SAMPLE_SETTINGS.contact.maps_link,
    ]);
    // 155.232 for the room + 25.000 of add-ons, rounded to a whole rial: the WhatsApp total already includes them.
    expect(whatsapp.body).toContain("Total: *OMR 180*\nYou pay at the hotel.");
  });

  it("confirmation (ar) uses the Arabic room name and an Arabic long date with Latin digits", () => {
    const ctx = sampleContext("ar");
    const { whatsapp } = buildMessage("confirmation", ctx, "ar");
    expect(whatsapp.params[2]).toBe("غرفة ديلوكس بإطلالة على الجبل، سريران منفصلان + سيارة دفع رباعي، اتجاه واحد صعوداً إلى الفندق");
    expect(whatsapp.params[3]).toMatch(/2026/);
    expect(whatsapp.params[3]).toMatch(/سبتمبر/);
    expect(whatsapp.params[6]).toBe("180");
  });

  it("the room parameter carries the bed layout only when the guest chose one", () => {
    const ctx = sampleContext("en");
    const plain = { ...ctx, booking: { ...ctx.booking, bed_preference: null, addons: [] } };
    expect(buildMessage("confirmation", plain, "en").whatsapp.params[2]).toBe("Deluxe Room, Mountain & Sunset View");
    expect(mail("confirmation", plain, "en").text).not.toMatch(/twin beds/i);
    expect(mail("confirmation", ctx, "en").text).toContain("twin beds");
  });

  it("pre-arrival params are (name, check-in date, maps link)", () => {
    const { whatsapp } = buildMessage("pre_arrival", sampleContext("en"), "en");
    expect(whatsapp.params[0]).toBe("Ahmed Al Nabhani");
    expect(whatsapp.params[1]).toBe("Thu, 17 Sep 2026");
    expect(whatsapp.params[2]).toBe(SAMPLE_SETTINGS.contact.maps_link);
  });

  it("post-stay review link falls back Google → TripAdvisor → website, never empty", () => {
    const g = buildMessage("post_stay", sampleContext("en", withReviews("https://g.page/r/x/review", "https://ta/y")), "en");
    expect(g.whatsapp.params).toEqual(["Ahmed Al Nabhani", "Thu, 17 Sep 2026", "Sat, 19 Sep 2026", "https://g.page/r/x/review"]);

    const t = buildMessage("post_stay", sampleContext("en", withReviews("", "https://ta/y")), "en");
    expect(t.whatsapp.params[3]).toBe("https://ta/y");

    const w = buildMessage("post_stay", sampleContext("en", withReviews("  ", "")), "en");
    expect(w.whatsapp.params[3]).toBe(SAMPLE_SETTINGS.contact.website);
    expect(w.whatsapp.params[3].length).toBeGreaterThan(0);
  });

  it("honours template names from settings", () => {
    const settings = {
      ...SAMPLE_SETTINGS,
      messaging: {
        ...SAMPLE_SETTINGS.messaging,
        whatsapp_templates: { confirmation: "custom_conf", pre_arrival: "custom_pre", post_stay: "custom_post" },
      },
    };
    expect(buildMessage("confirmation", sampleContext("en", settings), "en").whatsapp.templateName).toBe("custom_conf");
    expect(buildMessage("pre_arrival", sampleContext("en", settings), "en").whatsapp.templateName).toBe("custom_pre");
    expect(buildMessage("post_stay", sampleContext("en", settings), "en").whatsapp.templateName).toBe("custom_post");
  });

  it("collapses whitespace inside a guest name so Meta accepts it", () => {
    const ctx = sampleContext("en");
    ctx.booking.guest_name = "  Ahmed \n  Al   Nabhani\t";
    const { whatsapp } = buildMessage("confirmation", ctx, "en");
    expect(whatsapp.params[0]).toBe("Ahmed Al Nabhani");
  });
});

describe("Emails", () => {
  for (const locale of LOCALES) {
    it(`confirmation email (${locale}) carries ref, total, pay-at-hotel, manage link, dir/lang`, () => {
      const ctx = sampleContext(locale);
      const email = mail("confirmation", ctx, locale);
      expect(email.subject).toContain("SAMA-26-K7P3QX");
      expect(email.html).toContain("SAMA-26-K7P3QX");
      expect(email.html).toContain("OMR 180<");
      expect(email.html).toContain("− OMR 0.232");
      expect(email.html).toContain(`lang="${locale}"`);
      expect(email.html).toContain(`dir="${locale === "ar" ? "rtl" : "ltr"}"`);
      expect(email.html).toContain("#3b171b");
      for (const file of ["logo.png", "hotel.jpg", "star.png"]) expect(email.html).toContain(`/images/email/${file}`);
      expect(email.html).toContain(ctx.links.manage);
      expect(email.html).toContain("/manage?token=");
      expect(email.html).toContain(SAMPLE_SETTINGS.contact.maps_link);
      expect(email.text).toContain("SAMA-26-K7P3QX");
      expect(email.text).toContain("OMR 180\n");
      expect(email.text).toContain(`${locale === "ar" ? "التقريب" : "Rounding"}: − OMR 0.232`);
      if (locale === "en") {
        expect(email.html).toContain("Pay at the hotel");
        expect(email.text).toContain("Pay at the hotel");
        expect(email.html).toContain("Service charge 8 %");
        expect(email.html).toContain("Tourism fee 4 %");
        expect(email.html).toContain("VAT 5 %");
        expect(email.html).toContain(SAMPLE_SETTINGS.cancellation.policy_en);
      } else {
        expect(email.html).toContain("الدفع في الفندق");
        expect(email.html).toContain(SAMPLE_SETTINGS.cancellation.policy_ar);
      }
    });
  }

  it("confirmation email itemises the add-ons with their notes and subtotal, then mentions the booked pickup", () => {
    const ctx = sampleContext("en");
    const email = mail("confirmation", ctx, "en");
    expect(email.html).toContain("APEX Zipline × 2 — Arrival day, afternoon");
    expect(email.html).toContain("4WD car, one way up to the hotel × 1");
    expect(email.html).toContain("Add-ons (paid at the hotel)");
    expect(email.html).toContain("25.000");
    expect(email.html).toContain("Your 4WD pickup at the Birkat Al Mouz checkpoint is booked");
    expect(email.text).toContain("Add-ons (paid at the hotel): OMR 25.000");
    // The add-on subtotal comes after the tax lines and before the total.
    const order = ["VAT 5 %", "APEX Zipline × 2", "Add-ons (paid at the hotel)", "Total"].map((s) => email.html.indexOf(s));
    expect([...order].sort((a, b) => a - b)).toEqual(order);

    const ar = mail("confirmation", sampleContext("ar"), "ar").html;
    expect(ar).toContain("أبكس زيبلاين × 2");
    expect(ar).toContain("الخدمات الإضافية (تُدفع في الفندق)");
  });

  it("confirmation email without add-ons keeps the plain 4WD reminder and no add-on rows", () => {
    const ctx = sampleContext("en");
    ctx.booking.addons = [];
    ctx.booking.addons_omr = 0;
    ctx.booking.total_omr = 155.232; // made before totals were rounded
    const email = mail("confirmation", ctx, "en");
    expect(email.html).not.toContain("Add-ons (paid at the hotel)");
    expect(email.html).not.toContain("pickup at the Birkat Al Mouz checkpoint is booked");
    expect(email.html).toContain("You need a 4WD or an electric car for the climb");
    expect(email.html).toContain("155.232");
    expect(email.html).not.toContain("Rounding");
  });

  it("cancelled add-on rows disappear from the emails", () => {
    const ctx = sampleContext("en");
    ctx.booking.addons = (ctx.booking.addons ?? []).map((a) => (a.addon?.slug === "transfer-up" ? { ...a, status: "cancelled" } : a));
    const email = mail("confirmation", ctx, "en");
    expect(email.html).toContain("APEX Zipline × 2");
    expect(email.html).not.toContain("4WD car");
    expect(email.html).not.toContain("pickup at the Birkat Al Mouz checkpoint is booked");
  });

  it("a car up alone says one way; up and down read as one car, both ways", () => {
    const ctx = sampleContext("en");
    const one = mail("confirmation", ctx, "en");
    expect(one.html).toContain("4WD car, one way up to the hotel");
    expect(one.html).toContain("One way only: the drive back down");
    const up = (ctx.booking.addons ?? []).find((a) => a.addon?.slug === "transfer-up")!;
    ctx.booking.addons = [up, { ...up, id: "back", addon: { ...up.addon!, slug: "transfer-down" } }];
    const both = buildMessage("confirmation", ctx, "en");
    expect(both.email!.html).toContain("4WD car, both ways");
    expect(both.email!.html).not.toContain("one way");
    expect(both.email!.html).not.toContain("One way only");
    expect(both.whatsapp.params[2]).toContain("+ 4WD car, both ways");
  });

  it("confirmation email shows the discount line only when there is one", () => {
    const ctx = sampleContext("en");
    expect(mail("confirmation", ctx, "en").html).not.toContain("Discount");
    ctx.booking.discount_omr = 13.2;
    ctx.booking.promo_code = "SAMA10";
    const email = mail("confirmation", ctx, "en");
    expect(email.html).toContain("Discount (SAMA10)");
    expect(email.html).toContain("13.200");
  });

  it("pre-arrival email has the 5-point guide and directions button", () => {
    const ctx = sampleContext("en");
    ctx.booking.addons = [];
    const email = mail("pre_arrival", ctx, "en");
    for (const s of ["Only 4WD and electric cars can go up", "Charge an electric car well", "Birkat Al Mouz", "warm layers", "Fuel up", "Directions", "The Peak", "2:00 PM"]) {
      expect(email.html).toContain(s);
    }
    expect(email.html).toContain(`href="${SAMPLE_SETTINGS.contact.maps_link}"`);
    expect(email.text).toContain(SAMPLE_SETTINGS.contact.maps_link);
    expect(email.html).not.toContain("Add-ons");
  });

  it("pre-arrival email with a transfer up swaps the 4WD warning for the booked pickup and lists the add-ons", () => {
    const email = mail("pre_arrival", sampleContext("en"), "en");
    expect(email.html).toContain("Your 4WD pickup is booked");
    expect(email.html).toContain("we will confirm the time on WhatsApp");
    expect(email.html).not.toContain("Only 4WD and electric cars can go up");
    expect(email.html).toContain("APEX Zipline × 2 · 4WD car, one way up to the hotel × 1");
    expect(email.text).toContain("Add-ons: APEX Zipline × 2");
  });

  it("post-stay email has review button(s) and the SAMA10 code", () => {
    const one = mail("post_stay", sampleContext("en", withReviews("https://g/x", "")), "en").html;
    expect(one).toContain("SAMA10");
    expect(one).toContain('href="https://g/x"');
    expect(one).not.toContain("TripAdvisor");

    const both = mail("post_stay", sampleContext("en", withReviews("https://g/x", "https://ta/y")), "en").html;
    expect(both).toContain('href="https://g/x"');
    expect(both).toContain('href="https://ta/y"');
  });

  it("guest emails never ask for a reply to a WhatsApp message, and carry the hotel's own WhatsApp number", () => {
    for (const kind of EMAIL_KINDS) {
      const email = mail(kind, sampleContext("en"), "en");
      expect(email.html).not.toMatch(/reply to our WhatsApp/i);
      expect(email.text).toContain(SAMPLE_SETTINGS.contact.whatsapp);
    }
  });

  it("lays the maroon as an inline image wherever it is a background, and lets Gmail recolour it", () => {
    for (const kind of EMAIL_KINDS) {
      for (const locale of ["en", "ar"] as const) {
        const { html } = mail(kind, sampleContext(locale), locale);
        // Body, outer table, outer cell, logo cell. Outlook's phone apps repaint any of them that is a colour only.
        const maroon = html.match(/<[^>]*bgcolor="#3b171b"[^>]*>/g) ?? [];
        expect(maroon).toHaveLength(4);
        for (const tag of maroon) expect(tag).toContain("/images/email/maroon.png')");
        expect(html.match(/background-color:#3b171b/g)).toHaveLength(4);
        expect(html).toContain("u + .g-body .g-page{background-image:none !important;}");
      }
    }
  });

  it("confirmation keeps every booking fact: full name, both dates and times, nights, room, view, beds, guests", () => {
    const email = mail("confirmation", sampleContext("en"), "en");
    for (const s of ["Ahmed, we&#39;re expecting\u00a0you", "Ahmed Al Nabhani", "Thursday 17 September 2026", "from 2:00 PM", "Saturday 19 September 2026", "by 11:00 AM, after 2 nights", "Mountain &amp; Sunset View, twin beds", "2 adults, 1 child", "High floor if possible"]) {
      expect(email.html.replace(/'/g, "&#39;")).toContain(s);
    }
    expect(mail("confirmation", sampleContext("ar"), "ar").html).toContain("الخميس 17 سبتمبر 2026");
  });

  it("greets by first name only when the first word stands alone", () => {
    const heading = (name: string) => {
      const ctx = sampleContext("en");
      ctx.booking.guest_name = name;
      return mail("post_stay", ctx, "en").text.split("\n")[0];
    };
    expect(heading("Ahmed Al Nabhani")).toBe("Thank you, Ahmed");
    expect(heading("Abdul Rahman Said")).toBe("Thank you, Abdul Rahman Said");
    expect(heading("Dr. Sara Khan")).toBe("Thank you, Dr. Sara Khan");
    expect(heading("Sara")).toBe("Thank you, Sara");
  });

  it("escapes HTML in guest-supplied text", () => {
    const ctx = sampleContext("en");
    ctx.booking.guest_name = "<script>alert(1)</script>";
    const email = mail("confirmation", ctx, "en");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
  });
});

describe("renderPreview", () => {
  const kinds: MessageKind[] = [...EMAIL_KINDS];
  for (const kind of kinds) {
    it(`renders ${kind} for both channels and locales`, () => {
      for (const locale of LOCALES) {
        const w = renderPreview(kind, "whatsapp", locale);
        expect(w.channel).toBe("whatsapp");
        if (w.channel === "whatsapp") {
          expect(w.params).toHaveLength(TEMPLATE_PARAM_COUNT[kind]);
          expect(w.body.length).toBeGreaterThan(20);
        }
        const e = renderPreview(kind, "email", locale);
        expect(e.channel).toBe("email");
        if (e.channel === "email") {
          expect(e.subject.length).toBeGreaterThan(5);
          expect(e.html).toContain("<!doctype html>");
          expect(e.text.length).toBeGreaterThan(50);
        }
      }
    });
  }

  it("the check-in day guide and the one-month offer are WhatsApp only", () => {
    for (const kind of ["check_in_day", "return_offer"] as const) {
      expect(buildMessage(kind, sampleContext("en"), "en").email).toBeNull();
      expect(() => renderPreview(kind, "email", "en")).toThrow(/WhatsApp only/);
      expect(renderPreview(kind, "whatsapp", "ar").channel).toBe("whatsapp");
    }
  });
});

describe("meals in the emails", () => {
  function withBreakfast(locale: "en" | "ar") {
    const ctx = sampleContext(locale);
    const base = ctx.booking.addons![0];
    ctx.booking.addons = [
      {
        ...base,
        quantity: 1,
        unit_price_omr: 5,
        total_omr: 10,
        taxable: true,
        note: null,
        addon: { ...base.addon!, slug: "breakfast", kind: "meal", unit: "per_night", taxable: true, name_en: "Breakfast", name_ar: "الإفطار", tagline_en: "7 AM to 10 AM at Sama Restaurant", tagline_ar: "من 7 إلى 10 صباحاً في مطعم سما" },
      },
    ];
    return ctx;
  }

  it("confirmation shows the nights, the serving time, and the line above the taxes that count it", () => {
    const { text } = mail("confirmation", withBreakfast("en"), "en");
    expect(text).toMatch(/Breakfast · \d+ nights?: OMR 10\.000/);
    expect(text).toContain("Breakfast: 7 AM to 10 AM at Sama Restaurant");
    expect(text.indexOf("OMR 10.000")).toBeLessThan(text.indexOf("Service charge"));
    expect(text).not.toContain("Add-ons (paid at the hotel)");
    expect(text).not.toContain("Breakfast × 1");
  });

  it("breakfast in an offer's price reads as included, in the email and on WhatsApp", () => {
    for (const [locale, line, short] of [["en", /Breakfast · \d+ nights?: Included/, "Breakfast included"], ["ar", /الإفطار · .+: مشمول/, "الإفطار مشمول"]] as const) {
      const ctx = withBreakfast(locale);
      ctx.booking.addons = ctx.booking.addons!.map((a) => ({ ...a, unit_price_omr: 0, total_omr: 0 }));
      expect(mail("confirmation", ctx, locale).text).toMatch(line);
      expect(confirmationParams(ctx, locale)[2]).toContain(short);
      // A paid one stays as it was: in the email with its price, not on WhatsApp.
      expect(confirmationParams(withBreakfast(locale), locale)[2].includes(short)).toBe(false);
    }
  });

  it("an extra bed is a line of its own in the email and named behind the room on WhatsApp, in both languages", () => {
    for (const [locale, line] of [["en", /Extra bed · \d+ nights?: OMR 20\.000/], ["ar", /سرير إضافي · .+: OMR 20\.000/]] as const) {
      const ctx = withBreakfast(locale);
      const row = ctx.booking.addons![0];
      ctx.booking.addons = [{ ...row, unit_price_omr: 10, total_omr: 20, addon: { ...row.addon!, slug: "extra-bed", kind: "other", name_en: "Extra bed", name_ar: "سرير إضافي" } }];
      expect(mail("confirmation", ctx, locale).text).toMatch(line);
      expect(buildMessage("confirmation", ctx, locale).whatsapp!.params[2]).toMatch(locale === "en" ? / \+ Extra bed$/ : / \+ سرير إضافي$/);
    }
  });

  it("Arabic confirmation has the Arabic name and time", () => {
    const { text } = mail("confirmation", withBreakfast("ar"), "ar");
    expect(text).toContain("الإفطار: من 7 إلى 10 صباحاً في مطعم سما");
  });
});
