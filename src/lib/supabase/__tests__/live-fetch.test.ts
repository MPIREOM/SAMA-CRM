import { afterEach, describe, expect, it, vi } from "vitest";
import { createPublicClient } from "../public";

describe("public database reads", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("are never stored in the Next.js data cache", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response("[]", { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await createPublicClient().from("bk_room_types").select("*");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.cache).toBe("no-store");
  });
});
