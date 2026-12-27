import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendWhatsAppImage } from "@/lib/whatsapp";
import { isWithin24h } from "@/lib/utils";
import {
  CHAT_PHOTO_BUCKET,
  CHAT_PHOTO_MAX_BYTES,
  CHAT_PHOTO_MAX_CAPTION,
  chatPhotoPath,
  chatPhotoRecord,
  isJpeg,
  isUuid,
} from "@/lib/inbox/chat-photo";
import { logStaffReply, pauseAssistantAfterReply } from "@/lib/inbox/staff-reply";

// A photo from staff in the WhatsApp inbox, with an optional caption. Both
// roles may send. Only inside the 24h window: WhatsApp has no plain photo
// outside it, and the re-engagement template carries text only.
//
// The file goes to a private bucket. WhatsApp downloads pictures by link, so it
// gets a signed one that stops working after LINK_SECONDS.

export const dynamic = "force-dynamic";

const LINK_SECONDS = 3600;

export async function POST(req: Request) {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

    const form = await req.formData().catch(() => null);
    const contactId = form?.get("contactId");
    const photo = form?.get("photo");
    const rawCaption = form?.get("caption");
    if (typeof contactId !== "string" || !isUuid(contactId)) {
      return NextResponse.json({ error: "invalid_contact" }, { status: 400 });
    }
    const caption = typeof rawCaption === "string" ? rawCaption.replace(/\r\n/g, "\n").trim() : "";
    if (caption.length > CHAT_PHOTO_MAX_CAPTION) {
      return NextResponse.json({ error: "caption_too_long" }, { status: 400 });
    }
    if (!(photo instanceof Blob) || photo.size === 0 || photo.size > CHAT_PHOTO_MAX_BYTES) {
      return NextResponse.json({ error: "invalid_photo" }, { status: 400 });
    }
    // The inbox page turns every picture into a JPEG first; the name and type
    // of an upload prove nothing, so look at the bytes.
    const bytes = new Uint8Array(await photo.arrayBuffer());
    if (!isJpeg(bytes)) return NextResponse.json({ error: "invalid_photo" }, { status: 400 });

    // User-scoped client: RLS decides whether this account may see the guest.
    const { data: contact, error: contactErr } = await supabase.from("contacts").select("*").eq("id", contactId).maybeSingle();
    if (contactErr) throw contactErr;
    if (!contact) return NextResponse.json({ error: "contact_not_found" }, { status: 404 });
    if (!isWithin24h(contact.last_inbound_at)) {
      return NextResponse.json({ error: "outside_window" }, { status: 422 });
    }

    const admin = createAdminClient();
    const bucket = admin.storage.from(CHAT_PHOTO_BUCKET);
    const photoId = randomUUID();
    const path = chatPhotoPath(contact.id, photoId);
    const { error: upErr } = await bucket.upload(path, bytes, { contentType: "image/jpeg", upsert: false });
    if (upErr) throw upErr;
    const { data: link, error: linkErr } = await bucket.createSignedUrl(path, LINK_SECONDS);
    if (linkErr || !link) throw linkErr ?? new Error("no_signed_link");

    const result = await sendWhatsAppImage(contact.phone, link.signedUrl, caption);
    if (!result.ok) console.error("Photo not sent:", result.error);
    const message = await logStaffReply(admin, contact.id, chatPhotoRecord(contact.id, photoId, caption), result);
    if (!result.ok) return NextResponse.json({ error: "send_failed" }, { status: 502 });

    await pauseAssistantAfterReply(admin, contact.id);
    return NextResponse.json({ ok: true, message });
  } catch (err) {
    console.error("POST /api/messages/send-photo failed:", err);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
