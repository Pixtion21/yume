/**
 * Energy-based voice activity detection for hands-free mode.
 *
 * Tracks the room's noise floor and calls it speech when the level stays
 * clearly above it for a moment; calls it the end once it has been quiet
 * long enough to be a pause between turns rather than between words.
 */
export interface VadOptions {
  /** Level must exceed noiseFloor * ratio (and minLevel) to count as voice. */
  ratio: number;
  minLevel: number;
  /** Voice must persist this long before "start". */
  startMs: number;
  /** Silence must persist this long before "end". */
  endMs: number;
  /** Ignore utterances shorter than this (coughs, clicks). */
  minSpeechMs: number;
}

export const DEFAULT_VAD: VadOptions = { ratio: 3, minLevel: 0.012, startMs: 140, endMs: 800, minSpeechMs: 350 };

export type VadEvent = "start" | "end" | "discard" | null;

export class Vad {
  private floor = 0.005;
  private speaking = false;
  private voiced = 0;
  private quiet = 0;
  private speechMs = 0;
  readonly o: VadOptions;
  /** Raise the bar temporarily (e.g. while Yume is talking, to resist echo). */
  sensitivity = 1;

  constructor(opts: Partial<VadOptions> = {}) {
    this.o = { ...DEFAULT_VAD, ...opts };
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  update(rms: number, dtMs: number): VadEvent {
    const o = this.o;
    const threshold = Math.max(o.minLevel, this.floor * o.ratio) * this.sensitivity;
    const voice = rms > threshold;

    // Noise floor: fall quickly, rise slowly, and never learn from speech.
    if (!this.speaking && !voice) {
      const k = rms < this.floor ? 0.05 : 0.005;
      this.floor += (rms - this.floor) * k;
      this.floor = Math.max(0.0005, Math.min(0.05, this.floor));
    }

    if (!this.speaking) {
      this.voiced = voice ? this.voiced + dtMs : 0;
      if (this.voiced >= o.startMs) {
        this.speaking = true;
        this.speechMs = this.voiced;
        this.quiet = 0;
        return "start";
      }
      return null;
    }

    this.speechMs += dtMs;
    this.quiet = voice ? 0 : this.quiet + dtMs;
    if (this.quiet >= o.endMs) {
      this.speaking = false;
      this.voiced = 0;
      return this.speechMs - this.quiet >= o.minSpeechMs ? "end" : "discard";
    }
    return null;
  }

  reset(): void {
    this.speaking = false;
    this.voiced = this.quiet = this.speechMs = 0;
  }
}
