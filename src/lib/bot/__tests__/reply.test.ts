import { describe, expect, it, vi } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { BOT_MODEL, generateReply, type CreateMessage, type ReplyDeps } from "../reply";

type Params = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;

function message(content: unknown[], stop_reason: string, model = BOT_MODEL) {
  return { id: "msg", type: "message", role: "assistant", model, content, stop_reason, usage: { input_tokens: 100, output_tokens: 20 } } as unknown as Anthropic.Beta.Messages.BetaMessage;
}
const text = (t: string) => ({ type: "text", text: t });
const toolUse = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input });

function scripted(...responses: Anthropic.Beta.Messages.BetaMessage[]) {
  const calls: Params[] = [];
  const create: CreateMessage = vi.fn(async (params) => {
    // Snapshot: the loop keeps appending to the same messages array.
    calls.push(JSON.parse(JSON.stringify(params)) as Params);
    const next = responses.shift();
    if (!next) throw new Error("no more scripted responses");
    return next;
  });
  return { create, calls };
}

const deps: ReplyDeps = {
  searchAvailability: async () => ({ rows: [], error: null }),
  getQuote: async () => ({ quote: null, error: "sold_out" }),
  roomNames: new Map(),
  maxRooms: 5,
  onGroupRequest: async () => true,
  siteOrigin: "https://www.samahotel.net",
  pictures: [{ id: "chalet-1", url: "https://www.samahotel.net/1.jpg", caption: { en: "Chalet", ar: "شاليه" }, page: "rooms/chalet" }],
  pictureReachable: async () => true,
  onStopOffers: async () => {},
};

const base = { system: "SYSTEM", today: "2026-12-06", history: [{ role: "user" as const, content: "Any rooms on Thursday?" }], deps };

describe("generateReply", () => {
  it("answers directly and sends the request the way the model requires", async () => {
    const { create, calls } = scripted(message([text("  Which dates would you like?  ")], "end_turn"));
    const r = await generateReply({ ...base, create });
    expect(r).toMatchObject({ text: "Which dates would you like?", handoff: null, outcome: "answered", usage: { input_tokens: 100, output_tokens: 20 } });

    const req = calls[0];
    expect(req.model).toBe("claude-opus-5-5");
    expect(req.fallbacks).toBe("default");
    expect(req.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(req.output_config).toEqual({ effort: "medium" });
    // Opus 5.5 rejects these: thinking stays on (adaptive) and tool choice stays automatic.
    expect(req).not.toHaveProperty("thinking");
    expect(req).not.toHaveProperty("tool_choice");
    expect(req).not.toHaveProperty("temperature");
    expect(req.system).toEqual([
      { type: "text", text: "SYSTEM", cache_control: { type: "ephemeral" } },
      { type: "text", text: expect.stringContaining("Today is Sunday, 2026-12-06") },
    ]);
    expect(req.messages).toEqual([{ role: "user", content: "Any rooms on Thursday?" }]);
  });

  it("runs the tools the model asks for and feeds every result back in one message", async () => {
    const thinking = { type: "thinking", thinking: "", signature: "sig" };
    const input = { check_in: "2026-12-10", check_out: "2026-12-12", adults: 2, children: 0, language: "en" };
    const { create, calls } = scripted(
      message([thinking, toolUse("t1", "check_availability", input), toolUse("t2", "check_availability", { ...input, check_out: "2026-12-13" })], "tool_use"),
      message([text("Sorry, nothing is free on those dates.")], "end_turn")
    );
    const r = await generateReply({ ...base, create });
    expect(r.text).toBe("Sorry, nothing is free on those dates.");
    expect(r.usage).toEqual({ input_tokens: 200, output_tokens: 40 });

    const second = calls[1].messages;
    expect(second).toHaveLength(3);
    // The assistant turn goes back unchanged, thinking block included.
    expect(second[1]).toEqual({ role: "assistant", content: [thinking, toolUse("t1", "check_availability", input), toolUse("t2", "check_availability", { ...input, check_out: "2026-12-13" })] });
    const results = second[2].content as { type: string; tool_use_id: string; is_error: boolean }[];
    expect(results.map((b) => [b.type, b.tool_use_id, b.is_error])).toEqual([
      ["tool_result", "t1", false],
      ["tool_result", "t2", false],
    ]);
  });

  it("reports a hand-over together with the message for the guest", async () => {
    const { create } = scripted(
      message([toolUse("t1", "hand_off_to_staff", { reason: "existing_booking", summary: "Wants to cancel." })], "tool_use"),
      message([text("Our reservations team will reply here shortly.")], "end_turn")
    );
    const r = await generateReply({ ...base, create });
    expect(r.handoff).toEqual({ reason: "existing_booking", summary: "Wants to cancel." });
    expect(r.text).toBe("Our reservations team will reply here shortly.");
  });

  it("sends nothing when the model declines or writes nothing", async () => {
    const refused = await generateReply({ ...base, create: scripted(message([], "refusal")).create });
    expect(refused).toMatchObject({ text: null, outcome: "refused" });
    const empty = await generateReply({ ...base, create: scripted(message([], "end_turn")).create });
    expect(empty).toMatchObject({ text: null, outcome: "empty" });
  });

  it("stops a loop that keeps calling tools", async () => {
    const loop = () => message([toolUse("t", "check_availability", {})], "tool_use");
    const { create } = scripted(loop(), loop(), loop(), loop(), loop(), loop());
    const r = await generateReply({ ...base, create });
    expect(r).toMatchObject({ text: null, outcome: "too_many_steps" });
    expect(create).toHaveBeenCalledTimes(5);
  });

  it("reports the model that actually answered after a fallback", async () => {
    const { create } = scripted(message([text("Hello")], "end_turn", "claude-opus-4-8"));
    expect((await generateReply({ ...base, create })).model).toBe("claude-opus-4-8");
  });

  it("lets API errors reach the caller (which stays silent and logs)", async () => {
    const create: CreateMessage = async () => {
      throw new Error("overloaded");
    };
    await expect(generateReply({ ...base, create })).rejects.toThrow("overloaded");
  });

  it("returns the chosen pictures, and removes a picture note the model wrote itself", async () => {
    const { create } = scripted(
      message([toolUse("t1", "send_pictures", { pictures: ["chalet-1"], language: "ar" })], "tool_use"),
      message([text("تفضلوا.\n[picture sent: شاليه]")], "end_turn")
    );
    const r = await generateReply({ ...base, create });
    expect(r.text).toBe("تفضلوا.");
    expect(r.chosen).toMatchObject({ language: "ar", pictures: [{ id: "chalet-1" }] });
  });

  it("drops the pictures when the reply is refused", async () => {
    const { create } = scripted(message([toolUse("t1", "send_pictures", { pictures: ["chalet-1"], language: "en" })], "tool_use"), message([], "refusal"));
    expect((await generateReply({ ...base, create })).chosen.pictures).toEqual([]);
  });
});
