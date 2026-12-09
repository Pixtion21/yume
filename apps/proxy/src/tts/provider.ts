import type { Alignment, MoodInput } from "@whisper/protocol";

export interface TtsCallbacks {
  /** PCM16LE mono at the configured sample rate, plus optional char timings for this chunk. */
  onAudio(pcm: Buffer, alignment?: Alignment): void;
  /** All text sent before end() has been synthesized. */
  onDone(): void;
  onError(err: Error): void;
}

export interface TtsSession {
  /** Queue text for synthesis. `flush` forces generation now instead of waiting for more text. */
  send(text: string, opts?: { flush?: boolean }): void;
  /** No more text is coming; onDone fires once the remaining audio has arrived. */
  end(): void;
  /** Stop immediately; no further callbacks fire. */
  abort(): void;
}

export interface TtsOpenOptions {
  /** Yume's mood at the start of the turn; shapes the voice settings. */
  mood?: MoodInput;
}

export interface TtsProvider {
  readonly sampleRate: number;
  /** Opens the upstream connection right away so it is warm by the time text arrives. */
  open(cb: TtsCallbacks, opts?: TtsOpenOptions): TtsSession;
}
