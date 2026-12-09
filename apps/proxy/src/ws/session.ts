import {
  AUDIO_SAMPLE_RATE,
  ClientMessage,
  decodeAudioFrame,
  FRAME_MIC,
  MAX_VOICE_SECONDS,
  MIC_SAMPLE_RATE,
  PROTOCOL_VERSION,
  type HistoryMessage,
  type MoodInput,
} from "@whisper/protocol";
import type { SttProvider } from "../stt/provider";
import { pcmRms } from "../stt/provider";
import type { LlmProvider } from "../llm/provider";
import type { TtsProvider } from "../tts/provider";
import type { RateLimiter } from "../limits/rate-limit";
import { Turn, type ClientSink } from "./turn-orchestrator";

export const HELLO_TIMEOUT_MS = 5_000;
export const MAX_FRAME_CHARS = 64 * 1024;

export interface SessionDeps {
  verifyToken(token: string): string | null;
  limiter: RateLimiter;
  llm: LlmProvider;
  tts: TtsProvider;
  stt: SttProvider;
  sink: ClientSink;
  close(code: number, reason: string): void;
  log(event: string, data: Record<string, unknown>): void;
}

/**
 * One client connection. Transport-agnostic so it can be tested without sockets.
 * Flow: hello (auth) -> ready -> user_message* / cancel*. A new user_message
 * while a turn is speaking cancels it (barge-in).
 */
export class ClientSession {
  private clientId: string | null = null;
  private turn: Turn | null = null;
  private lastTurnId = -1;
  private readonly helloTimer: NodeJS.Timeout;
  /** Microphone audio being collected for a voice turn. */
  private voice: { turnId: number; chunks: Buffer[]; bytes: number } | null = null;
  private stt: { turnId: number; abort: AbortController } | null = null;

  constructor(private readonly deps: SessionDeps) {
    this.helloTimer = setTimeout(() => this.deps.close(4001, "hello timeout"), HELLO_TIMEOUT_MS);
  }

  handleText(raw: string): void {
    if (raw.length > MAX_FRAME_CHARS) return this.deps.close(1009, "frame too large");

    let msg: ClientMessage;
    try {
      const parsed = ClientMessage.safeParse(JSON.parse(raw));
      if (!parsed.success) return this.badRequest(parsed.error.issues[0]?.message ?? "invalid message");
      msg = parsed.data;
    } catch {
      return this.badRequest("invalid JSON");
    }

    if (msg.type === "hello") {
      if (this.clientId) return this.badRequest("already authenticated");
      const id = this.deps.verifyToken(msg.token);
      clearTimeout(this.helloTimer);
      if (!id) {
        this.deps.sink.json({ type: "error", code: "unauthorized", message: "Invalid token.", retryable: false });
        return this.deps.close(4003, "unauthorized");
      }
      this.clientId = id;
      this.deps.log("session_ready", { clientId: id, clientVersion: msg.clientVersion });
      this.deps.sink.json({ type: "ready", protocolVersion: PROTOCOL_VERSION, sampleRate: this.deps.tts.sampleRate ?? AUDIO_SAMPLE_RATE });
      return;
    }

    if (!this.clientId) {
      this.deps.sink.json({ type: "error", code: "unauthorized", message: "Send hello first.", retryable: false });
      return this.deps.close(4003, "unauthorized");
    }

    if (msg.type === "cancel") {
      if (this.turn?.turnId === msg.turnId) this.turn.cancel();
      if (this.stt?.turnId === msg.turnId) this.stt.abort.abort();
      if (this.voice?.turnId === msg.turnId) this.voice = null;
      return;
    }

    if (msg.turnId <= this.lastTurnId) return this.badRequest("turnId must increase", msg.turnId);
    if (!this.admit(msg.turnId)) return;

    if (msg.type === "voice_end") {
      const voice = this.voice?.turnId === msg.turnId ? this.voice : null;
      this.voice = null;
      void this.voiceTurn(msg.turnId, voice ? Buffer.concat(voice.chunks) : Buffer.alloc(0), msg.history, msg.mood);
      return;
    }

    this.startTurn(msg.turnId, msg.text, msg.history, msg.mood);
  }

  /** Rate limit + barge-in shared by typed and spoken turns. */
  private admit(turnId: number): boolean {
    if (!this.deps.limiter.take(this.clientId!)) {
      this.deps.sink.json({
        type: "error",
        turnId,
        code: "rate_limited",
        message: "Too many messages; please wait a moment.",
        retryable: true,
      });
      return false;
    }
    this.lastTurnId = turnId;
    this.turn?.cancel();
    this.stt?.abort.abort();
    return true;
  }

  private async voiceTurn(turnId: number, pcm: Buffer, history: HistoryMessage[], mood?: MoodInput): Promise<void> {
    // Too short or near-silent: don't spend an STT call (and avoid Whisper hallucinating).
    if (pcm.byteLength < MIC_SAMPLE_RATE * 2 * 0.25 || pcmRms(pcm) < 0.002) {
      this.deps.sink.json({ type: "transcript", turnId, text: "" });
      return;
    }
    const abort = new AbortController();
    this.stt = { turnId, abort };
    try {
      const { text, ms } = await this.deps.stt.transcribe(pcm, MIC_SAMPLE_RATE, abort.signal);
      if (abort.signal.aborted) return;
      this.deps.log("stt", { clientId: this.clientId, turnId, sttMs: ms, audioMs: Math.round((pcm.byteLength / 2 / MIC_SAMPLE_RATE) * 1000), chars: text.length });
      this.deps.sink.json({ type: "transcript", turnId, text });
      if (text) this.startTurn(turnId, text.slice(0, 2_000), history, mood);
    } catch (err) {
      if (abort.signal.aborted) return;
      this.deps.log("stt_error", { clientId: this.clientId, turnId, message: err instanceof Error ? err.message : String(err) });
      this.deps.sink.json({ type: "error", turnId, code: "stt_failed", message: "I couldn't make out what you said.", retryable: true });
    } finally {
      if (this.stt?.abort === abort) this.stt = null;
    }
  }

  private startTurn(turnId: number, text: string, history: HistoryMessage[], mood?: MoodInput): void {
    const msg = { turnId };
    const turn = new Turn(msg.turnId, {
      llm: this.deps.llm,
      tts: this.deps.tts,
      sink: this.deps.sink,
      log: (e, d) => this.deps.log(e, { clientId: this.clientId, ...d }),
    });
    this.turn = turn;
    turn.run({ text, history, mood }).catch((err: unknown) => {
      this.deps.log("turn_crash", { turnId: msg.turnId, message: err instanceof Error ? err.message : String(err) });
      if (!turn.isFinished) turn.cancel();
    });
  }

  /** Microphone frames for an upcoming voice turn (sent before its voice_end). */
  handleBinary(data: Uint8Array): void {
    if (!this.clientId) return this.deps.close(4003, "unauthorized");
    let frame;
    try {
      frame = decodeAudioFrame(data);
    } catch {
      return this.badRequest("malformed audio frame");
    }
    if (frame.type !== FRAME_MIC || frame.turnId <= this.lastTurnId) return;
    if (this.voice?.turnId !== frame.turnId) {
      if (this.voice && frame.turnId < this.voice.turnId) return; // stale
      this.voice = { turnId: frame.turnId, chunks: [], bytes: 0 };
    }
    if (this.voice.bytes + frame.pcm.byteLength > MAX_VOICE_SECONDS * MIC_SAMPLE_RATE * 2) return; // cap: ignore the rest
    this.voice.chunks.push(Buffer.from(frame.pcm));
    this.voice.bytes += frame.pcm.byteLength;
  }

  onClose(): void {
    clearTimeout(this.helloTimer);
    this.turn?.cancel();
    this.stt?.abort.abort();
    this.voice = null;
    this.turn = null;
  }

  private badRequest(message: string, turnId?: number): void {
    this.deps.sink.json({ type: "error", ...(turnId !== undefined ? { turnId } : {}), code: "bad_request", message, retryable: false });
  }
}
