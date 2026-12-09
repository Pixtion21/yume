import { buildMessages, moodLine, type LlmHandle, type LlmProvider, type LlmRequest, type LlmResult } from "./provider";

export interface GroqLlmConfig {
  apiKey: string;
  model: string;
  maxTokens: number;
  temperature: number;
  systemPrompt: string;
  /** gpt-oss models think before answering; "low" keeps first-token latency down. Omitted when unset. */
  reasoningEffort?: "low" | "medium" | "high";
  /** Injectable for tests. */
  fetch?: typeof fetch;
}

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

interface GroqChunk {
  model?: string;
  choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: GroqUsage | null;
  x_groq?: { usage?: GroqUsage | null; error?: { message?: string } };
  error?: { message?: string };
}

interface GroqUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
}

/**
 * Streams the persona reply from Groq's OpenAI-compatible chat completions API
 * (free tier available at console.groq.com). Plain fetch + SSE parsing: no extra
 * dependency.
 */
export class GroqLlm implements LlmProvider {
  constructor(private readonly cfg: GroqLlmConfig) {}

  start(req: LlmRequest, onText: (delta: string) => void): LlmHandle {
    const controller = new AbortController();
    const doFetch = this.cfg.fetch ?? fetch;

    const done = (async (): Promise<LlmResult> => {
      const res = await doFetch(GROQ_URL, {
        method: "POST",
        signal: controller.signal,
        headers: {
          authorization: `Bearer ${this.cfg.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: this.cfg.model,
          stream: true,
          stream_options: { include_usage: true },
          max_completion_tokens: this.cfg.maxTokens,
          temperature: this.cfg.temperature,
          ...(this.cfg.reasoningEffort ? { reasoning_effort: this.cfg.reasoningEffort } : {}),
          messages: [{ role: "system", content: systemFor(this.cfg.systemPrompt, req) }, ...buildMessages(req)],
        }),
      });

      if (!res.ok || !res.body) {
        const detail = await res.text().catch(() => "");
        throw new Error(`Groq HTTP ${res.status}${res.status === 429 ? " (rate limited)" : ""}: ${detail.slice(0, 300)}`);
      }

      let finish: string | null = null;
      let model: string | undefined;
      let usage: GroqUsage | undefined;

      for await (const data of sseData(res.body)) {
        if (data === "[DONE]") break;
        let chunk: GroqChunk;
        try {
          chunk = JSON.parse(data) as GroqChunk;
        } catch {
          continue;
        }
        const err = chunk.error ?? chunk.x_groq?.error;
        if (err) throw new Error(`Groq stream error: ${err.message ?? "unknown"}`);
        model ??= chunk.model;
        usage = chunk.usage ?? chunk.x_groq?.usage ?? usage;
        const choice = chunk.choices?.[0];
        const text = choice?.delta?.content;
        if (text) onText(text);
        if (choice?.finish_reason) finish = choice.finish_reason;
      }

      return {
        stopReason: finish === "length" ? "max_tokens" : finish === "stop" ? "end_turn" : finish,
        model,
        usage: {
          inputTokens: usage?.prompt_tokens ?? 0,
          outputTokens: usage?.completion_tokens ?? 0,
          cacheReadTokens: usage?.prompt_tokens_details?.cached_tokens ?? 0,
          cacheWriteTokens: 0,
        },
      };
    })();

    return { done, abort: () => controller.abort() };
  }
}

/** Yields the `data:` payloads of a server-sent-events stream. */
export async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buf = "";
  for await (const bytes of body) {
    buf += decoder.decode(bytes, { stream: true });
    let nl: number;
    while ((nl = buf.search(/\r?\n/)) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(buf[nl] === "\r" ? nl + 2 : nl + 1);
      if (line.startsWith("data:")) yield line.slice(5).trimStart();
    }
  }
  if (buf.startsWith("data:")) yield buf.slice(5).trimStart();
}

function systemFor(prompt: string, req: LlmRequest): string {
  const line = moodLine(req.mood);
  return line ? `${prompt}

${line}` : prompt;
}
