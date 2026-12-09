import { speechText } from "../pipeline/speech-text";
import {
  encodeAudioFrame,
  type HistoryMessage,
  type MoodInput,
  type ServerMessage,
  type TurnEndReason,
  type TurnTimings,
  type TurnUsage,
} from "@whisper/protocol";
import { Chunker, type ChunkerOptions } from "../pipeline/chunker";
import { TagParser } from "../pipeline/tag-parser";
import type { LlmHandle, LlmProvider, LlmResult } from "../llm/provider";
import type { TtsProvider, TtsSession } from "../tts/provider";

export interface ClientSink {
  json(msg: ServerMessage): void;
  binary(frame: Uint8Array<ArrayBuffer>): void;
}

export interface TurnDeps {
  llm: LlmProvider;
  tts: TtsProvider;
  sink: ClientSink;
  chunker?: Partial<ChunkerOptions>;
  log?: (event: string, data: Record<string, unknown>) => void;
  now?: () => number;
}

export const REFUSAL_LINE = "Mm... let's let that one rest, okay? We can talk about something else.";
const PAUSE_TEXT = { short: "... ", long: "...... " } as const;

/**
 * One conversational turn: LLM stream -> tag parser -> chunker -> TTS -> client.
 *
 * The TTS socket is opened at turn start, in parallel with the LLM request, so
 * its handshake is off the critical path. cancel() aborts both upstreams and
 * guarantees nothing more is sent for this turn except a final turn_end.
 */
export class Turn {
  private readonly parser = new TagParser();
  private readonly chunker: Chunker;
  private readonly now: () => number;
  private readonly t0: number;
  private readonly timings: Partial<TurnTimings> = {};
  private llm?: LlmHandle;
  private tts?: TtsSession;
  private seq = 0;
  private spokenChars = 0;
  private ttsChars = 0;
  private finished = false;
  private cancelled = false;

  /** Clean text sent to TTS so far (what the user will hear if not cancelled). */
  spokenText = "";

  constructor(
    readonly turnId: number,
    private readonly deps: TurnDeps,
  ) {
    this.chunker = new Chunker(deps.chunker);
    this.now = deps.now ?? (() => performance.now());
    this.t0 = this.now();
  }

  get isFinished(): boolean {
    return this.finished;
  }

  async run(input: { text: string; history: HistoryMessage[]; mood?: MoodInput }): Promise<void> {
    let ttsDone!: () => void;
    let ttsFailed!: (e: Error) => void;
    const ttsFinished = new Promise<void>((res, rej) => {
      ttsDone = res;
      ttsFailed = rej;
    });
    ttsFinished.catch(() => {}); // handled below; avoid unhandled-rejection before we await it

    this.tts = this.deps.tts.open({
      onAudio: (pcm, alignment) => {
        if (this.cancelled) return;
        this.mark("ttsFirstAudioMs");
        const seq = this.seq++;
        this.deps.sink.binary(encodeAudioFrame(this.turnId, seq, pcm));
        if (alignment) this.deps.sink.json({ type: "alignment", turnId: this.turnId, seq, ...alignment });
      },
      onDone: () => ttsDone(),
      onError: (e) => ttsFailed(e),
    }, { mood: input.mood });

    let llmResult: LlmResult;
    try {
      this.llm = this.deps.llm.start(input, (delta) => this.onLlmText(delta));
      llmResult = await this.llm.done;
    } catch (err) {
      if (this.cancelled) return;
      this.tts.abort();
      return this.fail("llm_failed", err);
    }
    if (this.cancelled) return;

    this.parser.end();
    if (llmResult.stopReason === "refusal" && this.ttsChars === 0) {
      this.say(REFUSAL_LINE);
    }
    const rest = this.chunker.flush();
    if (rest) this.speak(rest);
    this.tts.end();

    try {
      await ttsFinished;
    } catch (err) {
      if (this.cancelled) return;
      return this.fail("tts_failed", err);
    }
    if (this.cancelled) return;

    const reason: TurnEndReason = llmResult.stopReason === "refusal" ? "refusal" : "complete";
    this.end(reason, {
      model: llmResult.model,
      ...llmResult.usage,
      ttsChars: this.ttsChars,
    });
  }

  cancel(): void {
    if (this.finished || this.cancelled) return;
    this.cancelled = true;
    this.llm?.abort();
    this.tts?.abort();
    this.end("cancelled");
  }

  private onLlmText(delta: string): void {
    if (this.cancelled) return;
    this.mark("llmFirstTokenMs");
    for (const ev of this.parser.feed(delta)) {
      if (ev.type === "text") {
        this.deps.sink.json({ type: "text_delta", turnId: this.turnId, text: ev.text });
        this.spokenChars += ev.text.length;
        for (const chunk of this.chunker.push(ev.text)) this.speak(chunk);
      } else if (ev.type === "expression") {
        this.deps.sink.json({ type: "expression", turnId: this.turnId, name: ev.name, atChar: this.spokenChars });
      } else {
        for (const chunk of this.chunker.push(PAUSE_TEXT[ev.length])) this.speak(chunk);
      }
    }
  }

  /** Text that also needs to appear in the subtitles (e.g. the refusal line). */
  private say(text: string): void {
    this.deps.sink.json({ type: "text_delta", turnId: this.turnId, text });
    for (const chunk of this.chunker.push(`${text} `)) this.speak(chunk);
  }

  private speak(chunk: string): void {
    const first = this.ttsChars === 0;
    if (first) this.mark("firstChunkMs");
    this.ttsChars += chunk.length;
    this.spokenText += (this.spokenText ? " " : "") + chunk;
    // Flush the first chunk so audio starts without waiting for ElevenLabs' own buffer to fill.
    this.tts!.send(speechText(chunk), { flush: first });
  }

  private mark(key: Exclude<keyof TurnTimings, "totalMs">): void {
    if (this.timings[key] === undefined) this.timings[key] = Math.round(this.now() - this.t0);
  }

  private fail(code: "llm_failed" | "tts_failed", err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    this.deps.log?.("turn_error", { turnId: this.turnId, code, message });
    // Upstream error details can include provider internals; the client gets a generic message.
    this.deps.sink.json({
      type: "error",
      turnId: this.turnId,
      code,
      message: code === "llm_failed" ? "The language model request failed." : "Speech synthesis failed.",
      retryable: true,
    });
    this.end("error");
  }

  private end(reason: TurnEndReason, usage?: TurnUsage): void {
    if (this.finished) return;
    this.finished = true;
    const timings: TurnTimings = { ...this.timings, totalMs: Math.round(this.now() - this.t0) };
    this.deps.sink.json({ type: "turn_end", turnId: this.turnId, reason, timings, ...(usage ? { usage } : {}) });
    this.deps.log?.("turn_end", { turnId: this.turnId, reason, ...timings, ...usage });
  }
}
