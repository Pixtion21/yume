import WebSocket from "ws";
import type { Alignment } from "@whisper/protocol";
import type { TtsCallbacks, TtsOpenOptions, TtsProvider, TtsSession } from "./provider";
import { voiceSettingsFor } from "./mood-voice";

export interface ElevenLabsConfig {
  apiKey: string;
  voiceId: string;
  modelId: string;
  sampleRate: 16_000 | 22_050 | 24_000 | 44_100;
  voiceSettings: {
    stability: number;
    similarity_boost: number;
    style: number;
    use_speaker_boost: boolean;
    speed?: number;
  };
  /** Characters buffered before ElevenLabs generates, per successive generation. */
  chunkLengthSchedule: number[];
}

interface ElevenLabsAlignment {
  chars?: string[];
  charStartTimesMs?: number[];
  charDurationsMs?: number[];
  charsDurationsMs?: number[];
}

interface ElevenLabsMessage {
  audio?: string | null;
  isFinal?: boolean | null;
  alignment?: ElevenLabsAlignment | null;
  normalizedAlignment?: ElevenLabsAlignment | null;
  error?: string;
  message?: string;
}

/**
 * ElevenLabs WebSocket input streaming: text goes in as it arrives from the
 * LLM, PCM and per-character alignment come back.
 * Docs: https://elevenlabs.io/docs/api-reference/text-to-speech/v-1-text-to-speech-voice-id-stream-input
 *
 * One socket per turn: ElevenLabs closes idle input-streaming sockets after ~20 s,
 * so the socket is opened at turn start (in parallel with the LLM request).
 */
export class ElevenLabsTts implements TtsProvider {
  constructor(private readonly cfg: ElevenLabsConfig) {}

  get sampleRate(): number {
    return this.cfg.sampleRate;
  }

  open(cb: TtsCallbacks, opts: TtsOpenOptions = {}): TtsSession {
    const { cfg } = this;
    const params = new URLSearchParams({
      model_id: cfg.modelId,
      output_format: `pcm_${cfg.sampleRate}`,
      sync_alignment: "true",
    });
    const url = `wss://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(cfg.voiceId)}/stream-input?${params}`;
    const ws = new WebSocket(url, { headers: { "xi-api-key": cfg.apiKey } });

    const queue: string[] = [];
    let finished = false;
    let aborted = false;

    const sendRaw = (obj: unknown) => {
      if (aborted) return;
      const s = JSON.stringify(obj);
      if (ws.readyState === WebSocket.OPEN) ws.send(s);
      else queue.push(s);
    };
    const finish = () => {
      if (finished || aborted) return;
      finished = true;
      cb.onDone();
      if (ws.readyState === WebSocket.OPEN) ws.close(1000);
    };
    const fail = (err: Error) => {
      if (finished || aborted) return;
      finished = true;
      cb.onError(err);
      ws.terminate();
    };

    // Initial message: a single space opens the stream and carries the voice settings
    // (shifted toward her mood at the start of the turn).
    sendRaw({
      text: " ",
      voice_settings: voiceSettingsFor(cfg.voiceSettings, opts.mood),
      generation_config: { chunk_length_schedule: cfg.chunkLengthSchedule },
    });

    ws.on("open", () => {
      for (const s of queue) ws.send(s);
      queue.length = 0;
    });

    ws.on("message", (data) => {
      if (aborted || finished) return;
      let msg: ElevenLabsMessage;
      try {
        msg = JSON.parse(data.toString()) as ElevenLabsMessage;
      } catch {
        return;
      }
      if (msg.error) {
        fail(new Error(`ElevenLabs: ${msg.error}${msg.message ? ` - ${msg.message}` : ""}`));
        return;
      }
      if (msg.audio) {
        cb.onAudio(Buffer.from(msg.audio, "base64"), toAlignment(msg.normalizedAlignment ?? msg.alignment));
      }
      if (msg.isFinal) finish();
    });

    ws.on("close", (code, reason) => {
      if (code === 1000) finish();
      else fail(new Error(`ElevenLabs socket closed (${code}) ${reason.toString()}`.trim()));
    });

    ws.on("error", (err) => fail(err));

    return {
      send(text, opts) {
        if (!text) return;
        // ElevenLabs expects each text chunk to end with a space.
        sendRaw({ text: text.endsWith(" ") ? text : `${text} `, ...(opts?.flush ? { flush: true } : {}) });
      },
      end() {
        sendRaw({ text: "" }); // empty text = end of input; server sends isFinal and closes
      },
      abort() {
        aborted = true;
        queue.length = 0;
        ws.terminate();
      },
    };
  }
}

function toAlignment(a: ElevenLabsAlignment | null | undefined): Alignment | undefined {
  const durMs = a?.charDurationsMs ?? a?.charsDurationsMs;
  if (!a?.chars || !a.charStartTimesMs || !durMs) return undefined;
  return { chars: a.chars, startMs: a.charStartTimesMs, durMs };
}
