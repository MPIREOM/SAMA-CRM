import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@vercel/functions", () => ({ waitUntil: (p: Promise<unknown>) => void p }));

// A small in-memory stand-in for the tables the webhook touches.
type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {};
let failInsert = false;
function table(name: string) {
  const rows = (db[name] ??= []);
  const filters: ((r: Row) => boolean)[] = [];
  let patch: Row | null = null;
  let added: Row | null = null;
  const run = () => {
    if (added) return { data: added, error: null };
    const hit = rows.filter((r) => filters.every((f) => f(r)));
    if (patch) hit.forEach((r) => Object.assign(r, patch));
    return { data: hit, error: null };
  };
  const one = async () => {
    const { data } = run();
    return { data: Array.isArray(data) ? (data[0] ?? null) : data, error: null };
  };
  const q: Record<string, unknown> = {
    select: () => q,
    limit: () => q,
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
    in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
    update: (p: Row) => ((patch = p), q),
    insert: (row: Row) => {
      if (failInsert && name === "messages") return { error: new Error("database is down") };
      added = { id: `${name}-${rows.length + 1}`, ...row };
      rows.push(added);
      return q;
    },
    maybeSingle: one,
    single: one,
    then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
  };
  return q;
}
const files: string[] = [];
const storage = { from: () => ({ upload: async (path: string) => (files.push(path), { error: null }) }) };
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: (name: string) => table(name), storage }) }));

const bot = { enabled: false, pause_hours: 12 };
vi.mock("@/lib/bk/settings", () => ({ getSettings: async () => ({ bot }) }));
// Hoisted: the mock factory runs before this file's own constants exist.
const { respondToInbound } = vi.hoisted(() => ({ respondToInbound: vi.fn(async () => "skipped") }));
vi.mock("@/lib/bot/respond", () => ({ respondToInbound }));

import { POST } from "../route";

const SECRET = "whsec_test";
const HOTEL = "+96876832224";
const GUEST = "+96899123456";

function post(event: unknown, secret = SECRET) {
  const body = JSON.stringify(event);
  const t = String(Math.floor(Date.now() / 1000));
  const s = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return POST(new Request("https://hotel.example/api/webhooks/ycloud", { method: "POST", headers: { "YCloud-Signature": `t=${t},s=${s}` }, body }));
}
const inbound = (m: Row = {}) => ({
  id: "evt_1",
  type: "whatsapp.inbound_message.received",
  whatsappInboundMessage: { id: "y-in", wamid: "wamid.in", from: GUEST, to: HOTEL, type: "text", text: { body: "Running late" }, customerProfile: { name: "Salim" }, sendTime: "2026-12-22T10:00:00.000Z", ...m },
});
const updated = (m: Row) => ({ id: "evt_2", type: "whatsapp.message.updated", whatsappMessage: { from: HOTEL, to: GUEST, ...m } });

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k];
  failInsert = false;
  bot.enabled = false;
  respondToInbound.mockClear();
  vi.stubEnv("YCLOUD_API_KEY", "yc-key");
  vi.stubEnv("YCLOUD_WHATSAPP_NUMBER", HOTEL);
  vi.stubEnv("YCLOUD_WEBHOOK_SECRET", SECRET);
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/webhooks/ycloud", () => {
  it("refuses unsigned calls, and everything while the secret is missing", async () => {
    expect((await post(inbound(), "wrong")).status).toBe(401);
    vi.stubEnv("YCLOUD_WEBHOOK_SECRET", "");
    expect((await post(inbound())).status).toBe(503);
    expect(db.messages ?? []).toHaveLength(0);
  });

  it("puts a guest's message in the inbox once, creating the contact", async () => {
    expect((await post(inbound())).status).toBe(200);
    expect((await post(inbound())).status).toBe(200); // redelivery
    expect(db.contacts).toHaveLength(1);
    expect(db.contacts[0]).toMatchObject({ name: "Salim", phone: GUEST, consent: false });
    expect(db.contacts[0].last_inbound_at).toBeDefined();
    expect(db.messages).toHaveLength(1);
    expect(db.messages[0]).toMatchObject({ direction: "inbound", body: "Running late", provider_msg_id: "wamid.in", sent_at: "2026-12-22T10:00:00.000Z" });
    expect(respondToInbound).toHaveBeenCalledTimes(1);
  });

  it("ignores other numbers in the same YCloud account", async () => {
    await post(inbound({ to: "+96876903285" }));
    await post(updated({ from: "+96876903285", id: "y-x", wamid: "wamid.x", status: "sent", type: "text", text: { body: "x" } }));
    expect(db.messages ?? []).toHaveLength(0);
  });

  it("answers 500 when the message could not be stored, so YCloud sends it again", async () => {
    failInsert = true;
    expect((await post(inbound())).status).toBe(500);
    failInsert = false;
    expect((await post(inbound())).status).toBe(200);
    expect(db.messages).toHaveLength(1);
  });

  it.each(["STOP", "إيقاف", "stop"])("takes a guest who types %s off offers at once, without a reply", async (body) => {
    db.contacts = [{ id: "c1", phone: GUEST, consent: true, consent_source: "import", market: "Oman" }];
    expect((await post(inbound({ text: { body } }))).status).toBe(200);
    expect(db.contacts[0]).toMatchObject({ consent: false, consent_source: "whatsapp_stop", consent_at: expect.any(String) });
    expect(db.messages).toHaveLength(1);
    expect(respondToInbound).not.toHaveBeenCalled();
  });

  it("takes a guest who asks in a sentence off offers, and still lets the assistant answer", async () => {
    db.contacts = [{ id: "c1", phone: GUEST, consent: true, consent_source: "import" }];
    await post(inbound({ text: { body: "Please don't send me offers again. Is my room ready for Friday?" } }));
    expect(db.contacts[0]).toMatchObject({ consent: false, consent_source: "whatsapp_stop" });
    expect(respondToInbound).toHaveBeenCalledTimes(1);
  });

  it("does not mistake cancelling a booking for stopping offers", async () => {
    db.contacts = [{ id: "c1", phone: GUEST, consent: true, consent_source: "website_booking" }];
    await post(inbound({ text: { body: "Cancel my booking" } }));
    expect(db.contacts[0]).toMatchObject({ consent: true, consent_source: "website_booking" });
    expect(respondToInbound).toHaveBeenCalledTimes(1);
  });

  it("keeps the stop when storing the message fails and YCloud sends it again", async () => {
    db.contacts = [{ id: "c1", phone: GUEST, consent: true, consent_source: "import" }];
    failInsert = true;
    expect((await post(inbound({ text: { body: "STOP" } }))).status).toBe(500);
    failInsert = false;
    expect((await post(inbound({ text: { body: "STOP" } }))).status).toBe(200);
    expect(db.contacts[0]).toMatchObject({ consent: false, consent_source: "whatsapp_stop" });
    expect(db.messages).toHaveLength(1);
  });

  it("moves statuses forward only, and logs why a message failed", async () => {
    db.messages = [{ id: "m1", provider_msg_id: "wamid.1", status: "sent" }];
    db.bk_message_log = [{ id: "l1", provider_message_id: "wamid.1", status: "sent" }];
    const mine = { id: "y1", wamid: "wamid.1", externalId: "sama-crm:1", type: "template" };
    await post(updated({ ...mine, status: "read" }));
    await post(updated({ ...mine, status: "delivered" }));
    expect(db.messages[0].status).toBe("read");
    expect(db.bk_message_log[0].status).toBe("read");
    await post(updated({ ...mine, status: "failed", errorCode: "131026", errorMessage: "Undeliverable" }));
    expect(db.messages[0].status).toBe("failed");
    expect(db.bk_message_log[0].error).toBe("(#131026) Undeliverable");
  });

  it("copies a reply typed in YCloud's inbox into the conversation and quiets the assistant", async () => {
    bot.enabled = true;
    db.contacts = [{ id: "c1", phone: GUEST }];
    const reply = { id: "y5", wamid: "wamid.5", type: "text", text: { body: "Your room is ready" } };
    await post(updated({ ...reply, status: "sent" }));
    await post(updated({ ...reply, status: "sent" }));
    await post(updated({ ...reply, status: "delivered" }));
    expect(db.messages).toHaveLength(1);
    expect(db.messages[0]).toMatchObject({ contact_id: "c1", direction: "outbound", body: "Your room is ready", status: "delivered" });
    expect(db.contacts[0].bot_paused_until).toBeDefined();
  });

  it("does not copy the app's own sends a second time", async () => {
    db.contacts = [{ id: "c1", phone: GUEST }];
    await post(updated({ id: "y6", wamid: "wamid.6", externalId: "sama-crm:abc", status: "sent", type: "text", text: { body: "Hi" } }));
    expect(db.messages ?? []).toHaveLength(0);
  });

  describe("photos", () => {
    const image = { link: "https://api.ycloud.com/media/1", caption: "Our booking" };
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])));
    beforeEach(() => {
      files.length = 0;
      fetchMock.mockClear();
      vi.stubGlobal("fetch", fetchMock);
    });
    afterEach(() => vi.unstubAllGlobals());

    it("puts a guest's photo and its caption in the inbox, once", async () => {
      expect((await post(inbound({ type: "image", text: undefined, image }))).status).toBe(200);
      expect(db.messages[0]).toMatchObject({ direction: "inbound", provider_msg_id: "wamid.in" });
      await vi.waitFor(() => expect(db.messages[0].body).toMatch(/^\[photo\] \/api\/messages\/photo\/\S+\nOur booking$/));
      expect(respondToInbound).toHaveBeenCalledTimes(1);
      await post(inbound({ type: "image", text: undefined, image }));
      expect(db.messages).toHaveLength(1);
      expect(files).toHaveLength(1);
    });

    it("says that a photo came, with its caption, when the file cannot be fetched", async () => {
      fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }));
      expect((await post(inbound({ type: "image", text: undefined, image }))).status).toBe(200);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(db.messages[0].body).toBe("[image]\nOur booking");
      expect(files).toHaveLength(0);
    });

    it("takes a guest who writes STOP under a photo off offers", async () => {
      db.contacts = [{ id: "c1", phone: GUEST, consent: true, consent_source: "import" }];
      await post(inbound({ type: "image", text: undefined, image: { ...image, caption: "STOP" } }));
      expect(db.contacts[0]).toMatchObject({ consent: false, consent_source: "whatsapp_stop" });
    });

    it("copies a photo staff sent from YCloud's inbox", async () => {
      db.contacts = [{ id: "c1", phone: GUEST }];
      await post(updated({ id: "y7", wamid: "wamid.7", type: "image", image, status: "sent" }));
      await vi.waitFor(() => expect(db.messages[0].body).toMatch(/^\[photo\] /));
      expect(db.messages[0]).toMatchObject({ direction: "outbound" });
    });
  });
});
