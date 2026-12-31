import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { savePhoto } from "../save-photo";

const C = "11111111-1111-4111-8111-111111111111";
const M = "22222222-2222-4222-8222-222222222222";
const LINK = "https://api.ycloud.com/v2/whatsapp/media/download/1?sig=x";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);

let row: { id: string; contact_id: string; body: string } | null;
let uploads: { path: string; type: string; bytes: Uint8Array }[];
const admin = {
  from: () => ({
    select: () => ({ eq: () => ({ limit: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) }),
    update: (patch: object) => ({ eq: async () => (Object.assign(row!, patch), { error: null }) }),
  }),
  storage: {
    from: () => ({
      upload: async (path: string, bytes: Uint8Array, o: { contentType: string }) => (uploads.push({ path, type: o.contentType, bytes }), { error: null }),
    }),
  },
} as unknown as Parameters<typeof savePhoto>[0];

const keyOf = (call: unknown[]) => new Headers((call[1] as RequestInit).headers).get("X-API-Key");
const run = () => savePhoto(admin, "wamid.in", LINK, [0, 0]);
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  row = { id: M, contact_id: C, body: "[image]\nOur booking" };
  uploads = [];
  vi.stubEnv("YCLOUD_API_KEY", "yc-key");
  fetchMock = vi.fn(async () => new Response(JPEG));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("savePhoto", () => {
  it("keeps the file in the private bucket and shows it with its caption", async () => {
    expect(await run()).toBe("saved");
    expect(keyOf(fetchMock.mock.calls[0])).toBe("yc-key");
    expect(uploads).toEqual([{ path: `${C}/${M}.jpg`, type: "image/jpeg", bytes: JPEG }]);
    expect(row!.body).toBe(`[photo] /api/messages/photo/${C}/${M}\nOur booking`);
    expect(await run()).toBe("skipped"); // redelivered
    expect(uploads).toHaveLength(1);
  });

  it("gives the key to YCloud only, not to the host it forwards to or to a lookalike", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://files.example/p" } }));
    expect(await run()).toBe("saved");
    expect(fetchMock.mock.calls.map(keyOf)).toEqual(["yc-key", null]);
    row!.body = "[image]";
    await savePhoto(admin, "wamid.in", "https://notycloud.com/p", []);
    expect(keyOf(fetchMock.mock.calls[2])).toBeNull();
  });

  it("tries again after a passing fault, not after a refusal", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 503 })).mockRejectedValueOnce(new Error("network"));
    expect(await run()).toBe("saved");
    expect(fetchMock).toHaveBeenCalledTimes(3);

    row!.body = "[image]\nOur booking";
    fetchMock.mockClear();
    fetchMock.mockResolvedValue(new Response("", { status: 404 }));
    expect(await run()).toBe("failed");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(row!.body).toBe("[image]\nOur booking");
  });

  it("keeps nothing that is not a photo, is too large or comes over plain http", async () => {
    fetchMock.mockResolvedValue(new Response("<html>"));
    expect(await run()).toBe("failed");
    fetchMock.mockResolvedValue(new Response(JPEG, { headers: { "content-length": "9000000" } }));
    expect(await run()).toBe("failed");
    expect(await savePhoto(admin, "wamid.in", "http://api.ycloud.com/p", [])).toBe("failed");
    expect(uploads).toHaveLength(0);
  });

  it("leaves other messages alone", async () => {
    row!.body = "Hello";
    expect(await run()).toBe("skipped");
    row = null;
    expect(await run()).toBe("skipped");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
