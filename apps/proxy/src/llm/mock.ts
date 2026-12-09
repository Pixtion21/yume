import type { LlmHandle, LlmProvider, LlmRequest } from "./provider";

const REPLIES = [
  "<expr:smile>Mm, hello there... <pause:short>I'm right here with you. Let's take one slow breath together, okay?",
  "<expr:sleepy>Shh... it's alright. <pause:long>You've done enough for today. Just let your shoulders soften, a little more, and a little more.",
  "That's a lovely question. <expr:shy>I think... the quiet moments are where we find ourselves again. Stay a while?",
  "<mood:happy><expr:laugh>Oh, that makes me so happy to hear! <expr:excited>Tell me everything?",
  "<mood:sad><expr:sad>Oh... that sounds really hard. <pause:short>I'm here, okay? Take your time.",
];

/** Offline stand-in for the LLM: streams a canned reply word by word with realistic timing. */
export class MockLlm implements LlmProvider {
  private i = 0;

  constructor(private readonly opts: { firstTokenMs?: number; perTokenMs?: number } = {}) {}

  start(_req: LlmRequest, onText: (delta: string) => void): LlmHandle {
    const reply = REPLIES[this.i++ % REPLIES.length]!;
    const tokens = reply.match(/\S+\s*/g) ?? [];
    let aborted = false;
    let timer: NodeJS.Timeout | undefined;
    let rejectDone: (e: Error) => void = () => {};

    const done = new Promise<Awaited<LlmHandle["done"]>>((resolve, reject) => {
      rejectDone = reject;
      let idx = 0;
      const tick = () => {
        if (aborted) return;
        if (idx >= tokens.length) {
          resolve({
            stopReason: "end_turn",
            model: "mock",
            usage: { inputTokens: 0, outputTokens: tokens.length, cacheReadTokens: 0, cacheWriteTokens: 0 },
          });
          return;
        }
        onText(tokens[idx++]!);
        timer = setTimeout(tick, this.opts.perTokenMs ?? 25);
      };
      timer = setTimeout(tick, this.opts.firstTokenMs ?? 350);
    });

    return {
      done,
      abort: () => {
        aborted = true;
        clearTimeout(timer);
        rejectDone(new Error("aborted"));
      },
    };
  }
}
