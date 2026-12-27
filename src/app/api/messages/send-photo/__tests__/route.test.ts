import { beforeEach, describe, expect, it, vi } from "vitest";

const CONTACT = "11111111-1111-4111-8111-111111111111";
const PHOTO = "22222222-2222-4222-8222-222222222222";
type Row = Record<string, unknown>;

// Hoisted: the mock factories run before this file's own constants exist.
const s = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  contact: null as Record<string, unknown> | null,
  inserted: [] as Record<string, unknown>[],
  updated: [] as Record<string, unknown>[],
  files: new Map<string, Uint8Array>(),
  uploadError: null as Error | null,
  signedFor: [] as number[],
  bot: { enabled: true, pause_hours: 12 },
  sendImage: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/bk/settings", () => ({ getSettings: async () => ({ bot: s.bot }) }));
vi.mock("@/lib/whatsapp", () => ({ sendWhatsAppImage: s.sendImage }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: s.user } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: s.contact, error: null }) }) }) }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      insert: (row: Row) => (s.inserted.push(row), { select: () => ({ single: async () => ({ data: { id: "m1", ...row }, error: null }) }) }),
      update: (row: Row) => (s.updated.push(row), { eq: async () => ({ error: null }) }),
    }),
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, bytes: Uint8Array) => {
          if (s.uploadError) return { error: s.uploadError };
          s.files.set(`${bucket}/${path}`, bytes);
          return { error: null };
        },
        createSignedUrl: async (path: string, seconds: number) => (s.signedFor.push(seconds), { data: { signedUrl: `https://files.example/sign/${bucket}/${path}?token=t` }, error: null }),
        download: async (path: string) => {
          const f = s.files.get(`${bucket}/${path}`);
          return { data: f ? new Blob([f as unknown as BlobPart]) : null, error: f ? null : new Error("not found") };
        },
      }),
    },
  }),
}));

import { GET } from "../../photo/[contactId]/[photoId]/route";
import { POST } from "../route";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
function post(over: { photo?: Uint8Array | null; caption?: string; contactId?: string } = {}) {
  const form = new FormData();
  form.set("contactId", over.contactId ?? CONTACT);
  if (over.caption !== undefined) form.set("caption", over.caption);
  if (over.photo !== null) form.set("photo", new Blob([(over.photo ?? JPEG) as unknown as BlobPart], { type: "image/jpeg" }), "photo.jpg");
  return POST(new Request("https://hotel.example/api/messages/send-photo", { method: "POST", body: form }));
}
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

beforeEach(() => {
  s.user = { id: "u1" };
  s.contact = { id: CONTACT, phone: "+96800000000", last_inbound_at: hoursAgo(1) };
  s.inserted = [];
  s.updated = [];
  s.files.clear();
  s.signedFor = [];
  s.uploadError = null;
  s.bot.enabled = true;
  s.sendImage.mockReset().mockResolvedValue({ ok: true, messageId: "wamid.1", error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/messages/send-photo", () => {
  it("keeps the photo privately, gives WhatsApp a link that expires, logs it and pauses the assistant", async () => {
    const res = await post({ caption: " The chalets\r\nby the pool " });
    expect(res.status).toBe(200);
    const [path] = Array.from(s.files.keys());
    expect(path).toMatch(new RegExp(`^chat-photos/${CONTACT}/[0-9a-f-]{36}\\.jpg$`));
    expect(s.sendImage).toHaveBeenCalledWith("+96800000000", `https://files.example/sign/${path}?token=t`, "The chalets\nby the pool");
    expect(s.signedFor).toEqual([3600]);
    const id = path.slice(-40, -4);
    expect(s.inserted).toHaveLength(1);
    expect(s.inserted[0]).toMatchObject({ contact_id: CONTACT, direction: "outbound", status: "sent", provider_msg_id: "wamid.1", body: `[photo] /api/messages/photo/${CONTACT}/${id}\nThe chalets\nby the pool` });
    expect(new Date(s.updated[0].bot_paused_until as string).getTime()).toBeGreaterThan(Date.now() + 11 * 3600_000);
    // The link WhatsApp got is never stored or returned.
    expect(JSON.stringify([s.inserted, await res.json()])).not.toContain("token=");
  });

  it("sends nothing outside the 24-hour window", async () => {
    for (const last of [hoursAgo(25), null]) {
      s.contact = { ...s.contact, last_inbound_at: last };
      const res = await post();
      expect([res.status, await res.json()]).toEqual([422, { error: "outside_window" }]);
    }
    expect(s.sendImage).not.toHaveBeenCalled();
    expect(s.files.size).toBe(0);
  });

  it("refuses strangers, unknown guests and anything that is not a JPEG", async () => {
    expect((await post({ photo: new TextEncoder().encode("<svg/>") })).status).toBe(400);
    expect((await post({ photo: null })).status).toBe(400);
    expect((await post({ photo: new Uint8Array(4 * 1024 * 1024 + 1).fill(0xff) })).status).toBe(400);
    expect((await post({ caption: "x".repeat(1025) })).status).toBe(400);
    expect((await post({ contactId: "../../other" })).status).toBe(400);
    s.contact = null;
    expect((await post()).status).toBe(404);
    s.user = null;
    expect((await post()).status).toBe(401);
    expect(s.sendImage).not.toHaveBeenCalled();
    expect(s.files.size).toBe(0);
  });

  it("logs a refused photo as failed and leaves the assistant on", async () => {
    s.sendImage.mockResolvedValue({ ok: false, messageId: null, error: "(#131053) Media upload error" });
    expect((await post()).status).toBe(502);
    expect(s.inserted[0]).toMatchObject({ status: "failed" });
    expect(s.updated).toHaveLength(0);
  });

  it("sends nothing when the photo cannot be stored", async () => {
    s.uploadError = new Error("Bucket not found");
    expect((await post()).status).toBe(500);
    expect(s.sendImage).not.toHaveBeenCalled();
    expect(s.inserted).toHaveLength(0);
  });
});

describe("GET /api/messages/photo", () => {
  const get = (contactId = CONTACT, photoId = PHOTO) => GET(new Request("https://hotel.example/x"), { params: { contactId, photoId } });
  it("shows a photo only to signed-in staff who may see the guest", async () => {
    s.files.set(`chat-photos/${CONTACT}/${PHOTO}.jpg`, JPEG);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/^private/);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
    expect((await get(CONTACT, "../../secret")).status).toBe(404);
    s.contact = null;
    expect((await get()).status).toBe(404);
    s.user = null;
    expect((await get()).status).toBe(401);
  });
});
