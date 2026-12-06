/**
 * Turns audio features into mouth openness, tuned for whispered speech.
 *
 * Whispers have no voiced pitch and little loudness; their energy is breathy
 * noise in the 1.5–6 kHz band. So the envelope:
 *  - mixes overall RMS with high-band energy,
 *  - normalises against a slowly decaying running peak (adaptive gain),
 *  - gates out a noise floor so the mouth rests closed in silence,
 *  - opens fast (attack) and closes gently (release), framerate-independent.
 */
export interface EnvelopeOptions {
  /** Weight of high-band energy vs RMS (0..1). */
  hfWeight: number;
  /** Fraction of the running peak treated as silence. */
  gate: number;
  /** Seconds for the running peak to decay by ~63%. */
  peakDecaySec: number;
  /** Smoothing time constants (seconds). */
  attackSec: number;
  releaseSec: number;
  /** Below this absolute level, the input is silence however small the peak gets. */
  floor: number;
}

export const DEFAULT_ENVELOPE: EnvelopeOptions = {
  hfWeight: 0.6,
  gate: 0.12,
  peakDecaySec: 3,
  attackSec: 0.025,
  releaseSec: 0.09,
  floor: 0.002,
};

export class MouthEnvelope {
  private peak = 0;
  private value = 0;
  private readonly o: EnvelopeOptions;

  constructor(opts: Partial<EnvelopeOptions> = {}) {
    this.o = { ...DEFAULT_ENVELOPE, ...opts };
  }

  /**
   * @param rms     overall RMS of the last audio window (0..1)
   * @param hf      RMS-equivalent energy in the whisper band (0..1)
   * @param dtSec   time since the previous update
   * @returns mouth openness 0..1
   */
  update(rms: number, hf: number, dtSec: number): number {
    const o = this.o;
    const level = rms * (1 - o.hfWeight) + hf * o.hfWeight;

    this.peak = Math.max(level, this.peak * Math.exp(-dtSec / o.peakDecaySec));
    let target = 0;
    if (level > o.floor && this.peak > 0) {
      const norm = level / this.peak;
      target = Math.min(1, Math.max(0, (norm - o.gate) / (1 - o.gate)));
      target = Math.pow(target, 0.8) * 0.95; // slight curve: small sounds still show
    }

    const tau = target > this.value ? o.attackSec : o.releaseSec;
    this.value += (target - this.value) * (1 - Math.exp(-dtSec / tau));
    return this.value;
  }

  reset(): void {
    this.value = 0;
  }
}

/**
 * Energy of a frequency band from an AnalyserNode's dB spectrum, as an
 * RMS-like 0..1 value comparable with time-domain RMS.
 */
export function bandLevel(spectrumDb: Float32Array, sampleRate: number, fftSize: number, loHz: number, hiHz: number): number {
  const binHz = sampleRate / fftSize;
  const lo = Math.max(1, Math.floor(loHz / binHz));
  const hi = Math.min(spectrumDb.length - 1, Math.ceil(hiHz / binHz));
  if (hi < lo) return 0;
  let power = 0;
  for (let i = lo; i <= hi; i++) power += Math.pow(10, spectrumDb[i]! / 10);
  // Scale so a full-scale band-limited signal lands near 1.
  return Math.min(1, Math.sqrt(power / (hi - lo + 1)) * 2);
}
