/**
 * Wire protocol shared by the desktop client and the proxy.
 *
 * Transport: one WebSocket per client.
 *  - JSON text frames for control/events (ClientMessage / ServerMessage).
 *  - Binary frames for audio: [u8 type][u32 turnId BE][u32 seq BE][PCM16LE mono].
 *    type 1 = server -> client voice (24 kHz); type 2 = client -> server microphone (16 kHz).
 */
import { z } from "zod";

export const PROTOCOL_VERSION = 1;
export const AUDIO_SAMPLE_RATE = 24_000;
export const MIC_SAMPLE_RATE = 16_000;
/** Longest voice message the proxy accepts. */
export const MAX_VOICE_SECONDS = 60;

const TurnId = z.number().int().nonnegative().max(0xffff_ffff);

export const HistoryMessage = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(4_000),
});
export type HistoryMessage = z.infer<typeof HistoryMessage>;

/** Yume's lasting moods. "calm" is her default and what other moods fade back to. */
export const MOODS = ["calm", "happy", "excited", "sad", "sleepy", "shy", "worried"] as const;
export type MoodName = (typeof MOODS)[number];

export function isMood(name: string): name is MoodName {
  return (MOODS as readonly string[]).includes(name);
}

/** Her mood at the start of a turn, kept by the client (the proxy is stateless). */
export const MoodInput = z.object({
  name: z.enum(MOODS),
  intensity: z.number().min(0).max(1),
});
export type MoodInput = z.infer<typeof MoodInput>;

export const ClientMessage = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("hello"),
    token: z.string().min(1).max(1_024),
    clientVersion: z.string().max(64),
  }),
  z.object({
    type: z.literal("user_message"),
    turnId: TurnId,
    text: z.string().trim().min(1).max(2_000),
    history: z.array(HistoryMessage).max(40).default([]),
    mood: MoodInput.optional(),
  }),
  /** End of a spoken message whose audio was sent as mic frames with this turnId. */
  z.object({
    type: z.literal("voice_end"),
    turnId: TurnId,
    history: z.array(HistoryMessage).max(40).default([]),
    mood: MoodInput.optional(),
  }),
  z.object({
    type: z.literal("cancel"),
    turnId: TurnId,
  }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;
export type ClientMessageInput = z.input<typeof ClientMessage>;

/** Character-level timing for one audio chunk; times are relative to that chunk's first sample. */
export interface Alignment {
  chars: string[];
  startMs: number[];
  durMs: number[];
}

export interface TurnTimings {
  /** All values are ms since the proxy received the user_message. */
  llmFirstTokenMs?: number;
  firstChunkMs?: number;
  ttsFirstAudioMs?: number;
  totalMs: number;
}

export interface TurnUsage {
  model?: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  ttsChars: number;
}

export type TurnEndReason = "complete" | "cancelled" | "refusal" | "error";

export type ServerMessage =
  | { type: "ready"; protocolVersion: number; sampleRate: number }
  | { type: "text_delta"; turnId: number; text: string }
  /** What the user said in a voice turn; empty text means nothing was heard (no reply follows). */
  | { type: "transcript"; turnId: number; text: string }
  /**
   * Timed avatar event at a character offset in the reply: an expression name,
   * "ear_left|right|both", or "mood_<MoodName>" (her lasting mood changes there).
   */
  | { type: "expression"; turnId: number; name: string; atChar: number }
  | ({ type: "alignment"; turnId: number; seq: number } & Alignment)
  | {
      type: "turn_end";
      turnId: number;
      reason: TurnEndReason;
      timings: TurnTimings;
      usage?: TurnUsage;
    }
  | { type: "error"; turnId?: number; code: ErrorCode; message: string; retryable: boolean };

export type ErrorCode =
  | "bad_request"
  | "unauthorized"
  | "rate_limited"
  | "llm_failed"
  | "tts_failed"
  | "stt_failed"
  | "internal";

// ---------- binary audio frames ----------

export const FRAME_AUDIO = 1;
export const FRAME_MIC = 2;
export const FRAME_HEADER_BYTES = 9;

export function encodeAudioFrame(turnId: number, seq: number, pcm: Uint8Array, type: number = FRAME_AUDIO): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(FRAME_HEADER_BYTES + pcm.byteLength);
  const view = new DataView(out.buffer);
  view.setUint8(0, type);
  view.setUint32(1, turnId >>> 0);
  view.setUint32(5, seq >>> 0);
  out.set(pcm, FRAME_HEADER_BYTES);
  return out;
}

export interface AudioFrame {
  type: typeof FRAME_AUDIO | typeof FRAME_MIC;
  turnId: number;
  seq: number;
  pcm: Uint8Array;
}

export function decodeAudioFrame(buf: Uint8Array): AudioFrame {
  if (buf.byteLength < FRAME_HEADER_BYTES) throw new Error("frame too short");
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const type = view.getUint8(0);
  if (type !== FRAME_AUDIO && type !== FRAME_MIC) throw new Error(`unknown frame type ${type}`);
  return {
    type,
    turnId: view.getUint32(1),
    seq: view.getUint32(5),
    pcm: buf.subarray(FRAME_HEADER_BYTES),
  };
}
