"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Image as ImageIcon, ImagePlus, Loader2, MessageCircle, Send, X } from "lucide-react";
import { useLang } from "@/components/providers/lang-provider";
import { type Localized, type Strings } from "@/lib/i18n";
import { cn, formatDateTime, isWithin24h, WHATSAPP_WINDOW_MS } from "@/lib/utils";
import type { Contact, Message } from "@/lib/database.types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Textarea } from "@/components/ui/textarea";
import { ContactAvatar } from "@/components/inbox/conversation-list";
import { SentPicture } from "@/components/inbox/sent-picture";
import { parsePictureRecord } from "@/lib/bot/picture-record";
import { CHAT_PHOTO_MAX_CAPTION } from "@/lib/inbox/chat-photo";
import { photoOfMessage } from "@/lib/inbox/guest-photo";
import { preparePhoto } from "@/lib/inbox/prepare-photo";

/** Outcome of a send attempt, produced by the inbox orchestrator. */
export type SendResult = {
  ok: boolean;
  code: "sent" | "no_template" | "failed";
};

export type PhotoSendResult = "sent" | "window_closed" | "failed";

const STR = {
  assistant: { en: "Assistant", ar: "المساعد الآلي" },
  selectConversation: {
    en: "Select a conversation",
    ar: "اختر محادثة",
  },
  selectConversationDesc: {
    en: "Pick a guest from the list to view the chat.",
    ar: "اختر ضيفاً من القائمة لعرض المحادثة.",
  },
  windowOpen: {
    en: "Window open — free-form replies ({h}h left)",
    ar: "النافذة مفتوحة — ردود حرة (متبقي {h} س)",
  },
  windowClosed: {
    en: "Window closed — template will be used",
    ar: "النافذة مغلقة — سيتم استخدام قالب",
  },
  noMessages: {
    en: "No messages yet — say hello!",
    ar: "لا توجد رسائل بعد — ابدأ المحادثة!",
  },
  composerPlaceholder: {
    en: "Type a message…",
    ar: "اكتب رسالة…",
  },
  composerHint: {
    en: "Enter to send, Shift+Enter for a new line",
    ar: "Enter للإرسال، Shift+Enter لسطر جديد",
  },
  back: { en: "Back to conversations", ar: "العودة إلى المحادثات" },
  send: { en: "Send", ar: "إرسال" },
  addPhoto: { en: "Add a photo", ar: "إضافة صورة" },
  removePhoto: { en: "Remove the photo", ar: "إزالة الصورة" },
  photoReady: { en: "Photo ready to send", ar: "الصورة جاهزة للإرسال" },
  photoSending: { en: "Sending the photo…", ar: "جارٍ إرسال الصورة…" },
  captionPlaceholder: {
    en: "Add a caption (optional)",
    ar: "أضف تعليقاً (اختياري)",
  },
  photoWindowClosed: {
    en: "WhatsApp only allows photos within 24 hours of the guest's last message. You can send one as soon as the guest writes again.",
    ar: "يسمح واتساب بإرسال الصور خلال 24 ساعة فقط من آخر رسالة من الضيف. يمكنك إرسال صورة عندما يكتب الضيف مجدداً.",
  },
  photoUnreadable: {
    en: "This file can't be opened as a photo. Try a JPG or PNG picture.",
    ar: "تعذر فتح هذا الملف كصورة. جرّب صورة بصيغة JPG أو PNG.",
  },
  photoFailed: {
    en: "The photo could not be sent. It is still here, so you can try again.",
    ar: "تعذر إرسال الصورة. ما زالت هنا ويمكنك المحاولة مجدداً.",
  },
  captionTooLong: {
    en: "A caption can have up to 1,024 characters. Shorten it, or send the text on its own.",
    ar: "الحد الأقصى للتعليق 1024 حرفاً. اختصره أو أرسل النص وحده.",
  },
  photoArriving: { en: "Photo arriving…", ar: "الصورة في الطريق…" },
  photoNotHere: {
    en: "A photo that isn't saved here. You can see it in YCloud.",
    ar: "صورة غير محفوظة هنا. يمكنك رؤيتها في YCloud.",
  },
  noTemplateNotice: {
    en: "The 24-hour window is closed and no approved Meta template is configured. Set WHATSAPP_REENGAGE_TEMPLATE to an approved template name to re-engage this guest.",
    ar: "نافذة الـ24 ساعة مغلقة ولا يوجد قالب معتمد من ميتا. اضبط WHATSAPP_REENGAGE_TEMPLATE باسم قالب معتمد لإعادة التواصل مع هذا الضيف.",
  },
  sendFailedNotice: {
    en: "The message could not be sent. Check the WhatsApp API configuration and try again.",
    ar: "تعذر إرسال الرسالة. تحقق من إعدادات واجهة واتساب وحاول مجدداً.",
  },
} satisfies Strings;

const STATUS_LABELS: Record<string, Localized> = {
  sending: { en: "Sending…", ar: "جارٍ الإرسال…" },
  sent: { en: "Sent", ar: "تم الإرسال" },
  delivered: { en: "Delivered", ar: "تم التسليم" },
  read: { en: "Read", ar: "تمت القراءة" },
  failed: { en: "Failed", ar: "فشل الإرسال" },
};

/** Fetching a photo from WhatsApp takes seconds; after this it is not coming. */
const PHOTO_ARRIVES_WITHIN_MS = 2 * 60_000;

function mayStillArrive(sentAt: string | null): boolean {
  return Boolean(sentAt) && Date.now() - new Date(sentAt!).getTime() < PHOTO_ARRIVES_WITHIN_MS;
}

function remainingWindowHours(lastInboundAt: string): number {
  const elapsed = Date.now() - new Date(lastInboundAt).getTime();
  return Math.max(1, Math.ceil((WHATSAPP_WINDOW_MS - elapsed) / 3_600_000));
}

export function ChatThread({
  contact,
  messages,
  onSend,
  onSendPhoto,
  onBack,
  className,
}: {
  contact: Contact | null;
  /** Messages of the active contact, ascending by sent_at. */
  messages: Message[];
  onSend: (body: string) => Promise<SendResult>;
  onSendPhoto: (photo: Blob, caption: string) => Promise<PhotoSendResult>;
  /** Phones show the list or the chat; this returns to the list. */
  onBack: () => void;
  className?: string;
}) {
  const { lang } = useLang();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Localized | null>(null);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Which guest is open now: work that finishes after a switch must not land
  // in the next guest's composer.
  const contactIdRef = useRef(contact?.id);
  contactIdRef.current = contact?.id;

  // Re-render every minute so the 24h-window pill stays accurate.
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  // Reset composer state when switching guests.
  useEffect(() => {
    setText("");
    setNotice(null);
    setPhoto(null);
    setPreparing(false);
  }, [contact?.id]);

  // Free the preview's memory once it is replaced, sent or removed.
  useEffect(() => {
    if (!photo) return;
    return () => URL.revokeObjectURL(photo.url);
  }, [photo]);

  // Auto-scroll to the newest message, and again when its photo comes in.
  const newestBody = messages[messages.length - 1]?.body;
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, newestBody, contact?.id]);

  async function pickPhoto(file: File) {
    const guest = contact?.id;
    setNotice(null);
    setPreparing(true);
    let blob: Blob | null = null;
    try {
      blob = await preparePhoto(file);
    } catch {
      // Not a picture, or a format this browser cannot open: said below.
    }
    if (contactIdRef.current !== guest) return;
    setPreparing(false);
    if (blob) setPhoto({ blob, url: URL.createObjectURL(blob) });
    else setNotice(STR.photoUnreadable);
  }

  async function handleSendPhoto(blob: Blob) {
    const guest = contact?.id;
    const caption = text.trim();
    if (caption.length > CHAT_PHOTO_MAX_CAPTION) {
      setNotice(STR.captionTooLong);
      return;
    }
    setSending(true);
    setNotice(null);
    const result = await onSendPhoto(blob, caption);
    setSending(false);
    if (contactIdRef.current !== guest) return;
    if (result === "sent") {
      setPhoto(null);
      setText("");
    } else {
      setNotice(result === "window_closed" ? STR.photoWindowClosed : STR.photoFailed);
    }
  }

  async function handleSend() {
    if (sending || preparing || !contact) return;
    if (photo) return handleSendPhoto(photo.blob);
    const body = text.trim();
    if (!body) return;
    setSending(true);
    setNotice(null);
    setText("");
    const result = await onSend(body);
    if (result.code === "no_template") {
      setNotice(STR.noTemplateNotice);
      setText(body); // give the staff member their draft back
    } else if (result.code === "failed") {
      setNotice(STR.sendFailedNotice);
    }
    setSending(false);
  }

  if (!contact) {
    return (
      <Card className={cn("flex min-w-0 flex-1 flex-col items-center justify-center overflow-hidden", className)}>
        <EmptyState
          icon={<MessageCircle className="h-8 w-8" />}
          title={STR.selectConversation[lang]}
          description={STR.selectConversationDesc[lang]}
        />
      </Card>
    );
  }

  const windowOpen = isWithin24h(contact.last_inbound_at);
  const rows = Math.min(4, Math.max(1, text.split("\n").length));

  return (
    <Card className={cn("flex min-w-0 flex-1 flex-col overflow-hidden", className)}>
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3 border-b border-maroon-100 px-4 py-3">
        <Button type="button" variant="ghost" onClick={onBack} aria-label={STR.back[lang]} title={STR.back[lang]} className="-ms-2 w-10 shrink-0 px-0 md:hidden">
          <ArrowLeft className="h-5 w-5 rtl:-scale-x-100" />
        </Button>
        <ContactAvatar name={contact.name} />
        {/* The basis is what the name keeps for itself: when the label does not
            fit beside it, the label takes the next line instead of covering it. */}
        <div className="min-w-0 grow basis-28">
          <p className="line-clamp-2 break-words text-sm font-bold text-maroon-900">
            <bdi>{contact.name}</bdi>
          </p>
          <p className="whitespace-nowrap text-xs text-maroon-400">
            <span dir="ltr">{contact.phone}</span>
          </p>
        </div>
        <Badge variant={windowOpen ? "green" : "gray"}>
          {windowOpen && contact.last_inbound_at
            ? STR.windowOpen[lang].replace(
                "{h}",
                String(remainingWindowHours(contact.last_inbound_at))
              )
            : STR.windowClosed[lang]}
        </Badge>
      </div>

      {/* Messages */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto scrollbar-thin bg-maroon-50/50 p-4"
      >
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <p className="text-sm text-maroon-300">{STR.noMessages[lang]}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {messages.map((m) => {
              const outbound = m.direction === "outbound";
              const status = m.status ?? "";
              const statusLabel = STATUS_LABELS[status];
              const photo = photoOfMessage(m);
              const picture = photo?.url ? { url: photo.url, caption: photo.caption } : outbound && m.sent_by === "bot" ? parsePictureRecord(m.body) : null;
              return (
                <div
                  key={m.id}
                  className={cn(
                    "max-w-[70%]",
                    outbound ? "self-end" : "self-start"
                  )}
                >
                  <div
                    dir="auto"
                    className={cn(
                      "whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm shadow-sm",
                      outbound
                        ? "rounded-ee-md bg-maroon-800 text-gold-100"
                        : "rounded-ss-md border border-maroon-100 bg-white text-maroon-900"
                    )}
                  >
                    {picture ? (
                      <SentPicture {...picture} />
                    ) : photo ? (
                      <>
                        <span className="flex items-center gap-2 text-xs opacity-80">
                          <ImageIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          {(mayStillArrive(m.sent_at) ? STR.photoArriving : STR.photoNotHere)[lang]}
                        </span>
                        {photo.caption && <span className="mt-1.5 block">{photo.caption}</span>}
                      </>
                    ) : (
                      m.body
                    )}
                  </div>
                  <div
                    className={cn(
                      "mt-1 flex items-center gap-1.5 px-1 text-[10px] text-maroon-400",
                      outbound ? "justify-end" : "justify-start"
                    )}
                  >
                    {m.sent_by === "bot" && (
                      <>
                        <span className="font-semibold text-gold-600">{STR.assistant[lang]}</span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span>{formatDateTime(m.sent_at, lang)}</span>
                    {outbound && statusLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className={cn(
                            status === "failed" &&
                              "font-semibold text-crimson-600",
                            status === "read" && "font-semibold text-gold-600"
                          )}
                        >
                          {statusLabel[lang]}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="border-t border-maroon-100 p-3">
        {notice && (
          <div
            role="alert"
            className="mb-2 rounded-lg border border-crimson-200 bg-crimson-50 px-3 py-2 text-xs font-semibold text-crimson-700"
          >
            {notice[lang]}
          </div>
        )}
        {photo && (
          <div className="mb-2 flex items-center gap-3 rounded-lg border border-maroon-100 bg-maroon-50/50 p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.url} alt="" className="h-16 w-16 shrink-0 rounded-md object-cover" />
            <p className="min-w-0 flex-1 text-xs font-semibold text-maroon-700" aria-live="polite">
              {sending ? STR.photoSending[lang] : STR.photoReady[lang]}
            </p>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setPhoto(null)}
              disabled={sending}
              aria-label={STR.removePhoto[lang]}
              title={STR.removePhoto[lang]}
              className="w-10 shrink-0 px-0"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="flex items-end gap-2"
        >
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            data-testid="photo-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ""; // the same file can be picked again
              if (file) void pickPhoto(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => (windowOpen ? fileRef.current?.click() : setNotice(STR.photoWindowClosed))}
            disabled={sending || preparing}
            aria-label={STR.addPhoto[lang]}
            title={STR.addPhoto[lang]}
            className={cn("w-10 shrink-0 px-0", !windowOpen && "opacity-50")}
          >
            {preparing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
          </Button>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            rows={rows}
            placeholder={(photo ? STR.captionPlaceholder : STR.composerPlaceholder)[lang]}
            title={STR.composerHint[lang]}
            className="resize-none max-md:text-base"
            disabled={sending}
          />
          <Button
            type="submit"
            disabled={(!text.trim() && !photo) || sending || preparing}
            loading={sending}
            aria-label={STR.send[lang]}
            className="shrink-0"
          >
            {!sending && <Send className="h-4 w-4 rtl:-scale-x-100" />}
            <span className="hidden sm:inline">{STR.send[lang]}</span>
          </Button>
        </form>
      </div>
    </Card>
  );
}
