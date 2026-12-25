import { describe, expect, it } from "vitest";
import { readOptOut } from "../opt-out";

describe("readOptOut", () => {
  it.each([
    "STOP", "Stop.", "stop please", "unsubscribe", "Cancel", "إيقاف", "ايقاف", "\"إلغاء\"", "الغاء الرسائل", "توقف", "أوقفوا الرسائل", "وقفوا", "لا ترسلون لي",
  ])("takes a short request: %s", (body) => {
    expect(readOptOut(body)).toEqual({ optOut: true, only: true });
  });

  it.each([
    "Hello, please stop sending me messages about the hotel, thank you",
    "Hi I don't want to receive any more marketing messages from you please",
    "Could you please remove me from your list, I live abroad now",
    "Please don’t send me offers again, but is my room ready for Friday?",
    "no more promotional messages from the hotel to this number please",
    "السلام عليكم، لو سمحتم لا أريد استلام رسائل منكم بعد اليوم",
    "أرجو منكم إيقاف إرسال العروض إلى هذا الرقم وشكراً لكم",
    "لو سمحت احذفوا رقمي من عندكم ما عاد أسكن في عمان",
  ])("takes a clear sentence and lets the assistant answer the rest: %s", (body) => {
    expect(readOptOut(body)).toEqual({ optOut: true, only: false });
  });

  it.each([
    "I want to cancel my booking", "Cancel my reservation", "cancel SAMA-26-K7P3QX", "إلغاء الحجز", "أريد إلغاء حجزي",
    "Hi", "Do you have any offers this weekend?", "Can we make a stop at the petrol station on the way up?",
    "I don't want to miss your offers, please keep me posted on them", "Are there no more rooms? Any offers for next week?",
    "We stop in Nizwa for a night, any offers after that?", "لا أريد غرفة كبيرة، هل عندكم عروض على الشاليه؟", "ما هي العروض الحالية؟", "",
  ])("leaves everything else alone: %s", (body) => {
    expect(readOptOut(body).optOut).toBe(false);
  });
});
