import type { HistoryMessage } from "@whisper/protocol";

export interface LlmRequest {
  history: HistoryMessage[];
  text: string;
}

export interface LlmResult {
  stopReason: string | null;
  model?: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  };
}

export interface LlmHandle {
  /** Resolves when the reply is complete; rejects on error or abort. */
  done: Promise<LlmResult>;
  abort(): void;
}

export interface LlmProvider {
  start(req: LlmRequest, onText: (delta: string) => void): LlmHandle;
}

export const MAX_HISTORY_MESSAGES = 20;
export const MAX_HISTORY_CHARS = 2_000;

/**
 * Normalizes client-supplied history: keeps the most recent messages, truncates
 * long ones, makes it start with a user turn and alternate roles (merging
 * consecutive same-role messages), then appends the new user text.
 */
export function buildMessages(req: LlmRequest): HistoryMessage[] {
  const recent = req.history.slice(-MAX_HISTORY_MESSAGES);
  const merged: HistoryMessage[] = [];
  for (const m of recent) {
    const content = m.content.slice(0, MAX_HISTORY_CHARS).trim();
    if (!content) continue;
    if (merged.length === 0 && m.role !== "user") continue;
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) last.content += `\n${content}`;
    else merged.push({ role: m.role, content });
  }
  const last = merged[merged.length - 1];
  if (last && last.role === "user") last.content += `\n${req.text}`;
  else merged.push({ role: "user", content: req.text });
  return merged;
}
