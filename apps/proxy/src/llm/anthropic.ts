import Anthropic from "@anthropic-ai/sdk";
import { buildMessages, moodLine, type LlmHandle, type LlmProvider, type LlmRequest } from "./provider";

export interface AnthropicLlmConfig {
  apiKey?: string;
  model: string;
  effort: "low" | "medium" | "high";
  fastMode: boolean;
  maxTokens: number;
  systemPrompt: string;
}

/**
 * Streams the persona reply from the Claude Messages API.
 *
 * - The system prompt is frozen at startup and marked for prompt caching, so
 *   repeat turns reuse it (watch usage.cacheReadTokens in turn_end).
 * - Low effort keeps time-to-first-token short for conversational replies.
 * - Server-side fallbacks re-run a declined request on a fallback model inside
 *   the same call; if the whole chain declines, stop_reason is "refusal".
 */
export class AnthropicLlm implements LlmProvider {
  private readonly client: Anthropic;

  constructor(private readonly cfg: AnthropicLlmConfig) {
    // With no apiKey the SDK resolves credentials itself (ANTHROPIC_API_KEY, `ant auth login` profile, ...).
    this.client = cfg.apiKey ? new Anthropic({ apiKey: cfg.apiKey }) : new Anthropic();
  }

  start(req: LlmRequest, onText: (delta: string) => void): LlmHandle {
    const stream = this.client.beta.messages.stream({
      model: this.cfg.model,
      max_tokens: this.cfg.maxTokens,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: this.cfg.effort },
      ...(this.cfg.fastMode ? { speed: "fast" as const } : {}),
      system: [
        { type: "text", text: this.cfg.systemPrompt, cache_control: { type: "ephemeral" } },
        // After the cache breakpoint, so the persona prompt stays cached as her mood changes.
        ...(moodLine(req.mood) ? [{ type: "text" as const, text: moodLine(req.mood)! }] : []),
      ],
      messages: buildMessages(req),
    });

    stream.on("text", onText);

    const done = stream.finalMessage().then((m) => ({
      stopReason: m.stop_reason,
      model: m.model,
      usage: {
        inputTokens: m.usage.input_tokens,
        outputTokens: m.usage.output_tokens,
        cacheReadTokens: m.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: m.usage.cache_creation_input_tokens ?? 0,
      },
    }));

    return { done, abort: () => stream.abort() };
  }
}
