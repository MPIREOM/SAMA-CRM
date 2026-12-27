import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CHAT_PHOTO_BUCKET, chatPhotoPath, isUuid } from "@/lib/inbox/chat-photo";

// A photo staff sent to a guest, for the inbox. The bucket is private, so this
// address works only for a signed-in account that may see the guest.

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { contactId: string; photoId: string } }) {
  const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404 });
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    if (!isUuid(params.contactId) || !isUuid(params.photoId)) return notFound();

    // User-scoped client: RLS decides whether this account may see the guest.
    const { data: contact, error } = await supabase.from("contacts").select("id").eq("id", params.contactId).maybeSingle();
    if (error) throw error;
    if (!contact) return notFound();

    const { data: file } = await createAdminClient().storage.from(CHAT_PHOTO_BUCKET).download(chatPhotoPath(params.contactId, params.photoId));
    if (!file) return notFound();
    return new NextResponse(file, {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" },
    });
  } catch (err) {
    console.error("GET /api/messages/photo failed:", err);
    return NextResponse.json({ error: "server_error" }, { status: 500 });
  }
}
