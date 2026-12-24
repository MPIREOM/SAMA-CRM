// One assistant turn: send the conversation to Claude, run the tools it asks
// for, and return the text to send to the guest. The API call is injected so
// the loop is unit-tested without a network.

import type Anthropic from "@anthropic-ai/sdk";
import { BOT_TOOLS, runTool, type Handoff, type ToolDeps } from "./tools";
import { clampReply, dateNote, type ChatTurn } from "./prompt";
import { stripPictureNotes } from "./picture-record";

export const BOT_MODEL = "claude-opus-5-5";
const MAX_TOKENS = 8000;
// A guest question needs at most: look up availability, maybe once more for
// other dates, then answer. The cap stops a confused loop from running on.
const MAX_ITERATIONS = 5;

type BetaMessage = Anthropic.Beta.Messages.BetaMessage;
type BetaMessageParam = Anthropic.Beta.Messages.BetaMessageParam;
export type CreateMessage = (params: Anthropic.Beta.Messages.MessageCreateParamsNonStreaming) => Promise<BetaMessage>;

/** What a reply needs from outside; the hand-over and the chosen pictures are its own. */
export type ReplyDeps = Omit<ToolDeps, "onHandoff" | "chosen">;

export interface ReplyInput {
  /** Stable instructions + hotel facts (cached between requests). */
  system: string;
  /** Today's date in hotel time, YYYY-MM-DD. */
  today: string;
  /** Conversation so far, oldest first, ending with the guest's message. */
  history: ChatTurn[];
  deps: ReplyDeps;
  create: CreateMessage;
}

export interface ReplyResult {
  /** Text to send to the guest, or null when there is nothing safe to send. */
  text: string | null;
  /** Set when the assistant handed the conversation to staff. */
  handoff: Handoff | null;
  /** Pictures to send after the text, and the language of their captions. Empty when the reply failed. */
  chosen: ToolDeps["chosen"];
  outcome: "answered" | "refused" | "empty" | "too_many_steps";
  usage: { input_tokens: number; output_tokens: number };
  /** The model that produced the final message (differs from BOT_MODEL after a fallback). */
  model: string;
}

function textOf(message: BetaMessage): string {
  return message.content
    .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

export async function generateReply(input: ReplyInput): Promise<ReplyResult> {
  const messages: BetaMessageParam[] = input.history.map((t) => ({ role: t.role, content: t.content }));
  const usage = { input_tokens: 0, output_tokens: 0 };
  let handoff: Handoff | null = null;
  let model = BOT_MODEL;
  const chosen: ToolDeps["chosen"] = { pictures: [], language: "en" };
  const none: ToolDeps["chosen"] = { pictures: [], language: "en" };

  const deps: ToolDeps = {
    ...input.deps,
    chosen,
    onHandoff: (h) => {
      handoff = h;
    },
  };

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const response = await input.create({
      model: BOT_MODEL,
      max_tokens: MAX_TOKENS,
      // If a safety classifier declines the request, the API retries it on a
      // fallback model inside the same call instead of leaving the guest unanswered.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      system: [
        { type: "text", text: input.system, cache_control: { type: "ephemeral" } },
        { type: "text", text: dateNote(input.today) },
      ],
      tools: BOT_TOOLS,
      messages,
    });
    usage.input_tokens += response.usage.input_tokens;
    usage.output_tokens += response.usage.output_tokens;
    model = response.model;

    if (response.stop_reason === "refusal") {
      return { text: null, handoff, chosen: none, outcome: "refused", usage, model };
    }

    if (response.stop_reason === "tool_use") {
      const calls = response.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use");
      // Thinking blocks must go back unchanged, so the whole content is appended.
      messages.push({ role: "assistant", content: response.content });
      const results = await Promise.all(
        calls.map(async (call) => {
          const outcome = await runTool(call.name, call.input, deps);
          return { type: "tool_result" as const, tool_use_id: call.id, content: outcome.content, is_error: outcome.isError };
        })
      );
      messages.push({ role: "user", content: results });
      continue;
    }

    // end_turn, or max_tokens with whatever was written.
    const text = stripPictureNotes(textOf(response));
    // Pictures carry captions, so they can answer a guest on their own.
    if (!text && chosen.pictures.length === 0) return { text: null, handoff, chosen, outcome: "empty", usage, model };
    return { text: text ? clampReply(text) : null, handoff, chosen, outcome: "answered", usage, model };
  }

  return { text: null, handoff, chosen: none, outcome: "too_many_steps", usage, model };
}

/** Sent when the assistant hands over without writing anything itself (or cannot answer safely). */
export const HANDOFF_FALLBACK_TEXT =
  "شكراً لتواصلكم مع فندق سما. سيقوم فريق الحجوزات بالرد عليكم هنا في أقرب وقت.\n\nThank you for contacting Sama Hotel. Our reservations team will reply to you here shortly.";
