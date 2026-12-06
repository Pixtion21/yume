/**
 * Pure playback state machine for streamed PCM, shared by the AudioWorklet and tests.
 *
 *  idle ─push─► buffering ─(prebuffer reached or stream ended)─► playing
 *  playing ─buffer empty & ended─► idle ("drained")
 *  playing ─buffer runs low & not ended─► fades to silence, back to buffering ("underrun")
 *  stop(): the next ~60 ms are played as a fading tail, the queue is cleared at once.
 *
 * Nothing ever starts or stops at full volume, so there are no clicks: hard cuts
 * are especially jarring in quiet ASMR audio.
 */
export type PlayerEvent = "playing" | "drained" | "underrun" | "stopped";
export type PlayerState = "idle" | "buffering" | "playing";

export interface PlayerOptions {
  sampleRate: number;
  prebufferMs?: number;
  fadeInMs?: number;
  stopFadeMs?: number;
  underrunFadeMs?: number;
  capacitySec?: number;
}

export class PlayerCore {
  private readonly buf: Float32Array;
  private read = 0;
  private write = 0;
  private count = 0;
  private gain = 0;
  private ended = false;
  private tail: Float32Array | null = null;
  private tailPos = 0;
  private readonly prebuffer: number;
  private readonly inStep: number;
  private readonly underrunSamples: number;
  private readonly stopSamples: number;
  state: PlayerState = "idle";
  dropped = 0;

  constructor(opts: PlayerOptions) {
    const sr = opts.sampleRate;
    this.buf = new Float32Array(Math.round(sr * (opts.capacitySec ?? 120)));
    this.prebuffer = Math.round((sr * (opts.prebufferMs ?? 120)) / 1000);
    this.inStep = 1 / Math.max(1, Math.round((sr * (opts.fadeInMs ?? 8)) / 1000));
    this.underrunSamples = Math.max(1, Math.round((sr * (opts.underrunFadeMs ?? 10)) / 1000));
    this.stopSamples = Math.max(1, Math.round((sr * (opts.stopFadeMs ?? 60)) / 1000));
  }

  /** Samples of the current stream played so far (resets on stop and when a new stream starts). */
  played = 0;

  get buffered(): number {
    return this.count;
  }

  push(samples: Float32Array): void {
    if (this.state === "idle" && !this.tail) this.played = 0;
    let n = samples.length;
    const free = this.buf.length - this.count;
    if (n > free) {
      this.dropped += n - free;
      n = free;
    }
    for (let i = 0; i < n; i++) {
      this.buf[this.write] = samples[i]!;
      this.write = (this.write + 1) % this.buf.length;
    }
    this.count += n;
    if (this.state === "idle" && n > 0) this.state = "buffering";
  }

  /** The current stream has no more audio coming. */
  end(): void {
    this.ended = true;
  }

  /** Fade out what is playing over stopFadeMs and discard the rest of the queue. */
  stop(): void {
    const playingNow = this.state === "playing" && this.gain > 0;
    if (playingNow) {
      const n = Math.min(this.count, this.stopSamples);
      const tail = new Float32Array(this.stopSamples);
      for (let i = 0; i < n; i++) tail[i] = this.buf[(this.read + i) % this.buf.length]! * this.gain;
      this.tail = tail;
      this.tailPos = 0;
    }
    this.read = this.write = this.count = 0;
    this.played = 0;
    this.gain = 0;
    this.ended = false;
    this.state = "idle";
  }

  /** Fill `out` with the next block of samples; returns events that happened during the block. */
  render(out: Float32Array): PlayerEvent[] {
    const events: PlayerEvent[] = [];
    for (let i = 0; i < out.length; i++) {
      let s = 0;

      if (this.state === "buffering" && (this.count >= this.prebuffer || (this.ended && this.count > 0))) {
        this.state = "playing";
        this.gain = 0;
        events.push("playing");
      }

      if (this.state === "playing") {
        if (this.count > 0) {
          // Fade toward silence when the queue is about to run dry mid-stream.
          const target = this.ended || this.count > this.underrunSamples ? 1 : 0;
          if (target === 1) this.gain = Math.min(1, this.gain + this.inStep);
          else this.gain = Math.max(0, this.gain - 1 / this.underrunSamples);
          s = this.buf[this.read]! * this.gain;
          this.read = (this.read + 1) % this.buf.length;
          this.count--;
          this.played++;
        } else if (this.ended) {
          this.state = "idle";
          this.ended = false;
          this.gain = 0;
          events.push("drained");
        } else {
          this.state = "buffering";
          this.gain = 0;
          events.push("underrun");
        }
      }

      if (this.tail) {
        const t = this.tailPos / this.tail.length;
        s += this.tail[this.tailPos]! * (1 - t);
        if (++this.tailPos >= this.tail.length) {
          this.tail = null;
          events.push("stopped");
        }
      }

      out[i] = s;
    }
    return events;
  }
}

/** PCM16 little-endian bytes -> float samples in [-1, 1). */
export function pcm16ToFloat32(bytes: Uint8Array): Float32Array {
  const n = bytes.byteLength >> 1;
  const view = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = view.getInt16(i * 2, true) / 32768;
  return out;
}
