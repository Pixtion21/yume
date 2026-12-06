/// <reference lib="webworker" />
// Microphone capture: downsample whatever rate the device runs at to 16 kHz
// mono and post 20 ms frames (320 samples) to the main thread.

declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

export const MIC_RATE = 16_000;
const FRAME = 320;

export type MicReport = { type: "frame"; samples: Float32Array; rms: number };

class MicCaptureProcessor extends AudioWorkletProcessor {
  private readonly step = sampleRate / MIC_RATE;
  private pos = 0; // fractional read position into the incoming stream
  private prev = 0; // last input sample of the previous block (for interpolation)
  private out = new Float32Array(FRAME);
  private n = 0;

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0]?.[0];
    if (!input) return true;
    // Linear-interpolating resampler; mic speech is band-limited well below 8 kHz
    // after the browser's own processing, so aliasing is negligible.
    while (this.pos < input.length) {
      const i = Math.floor(this.pos);
      const frac = this.pos - i;
      const a = i === 0 ? this.prev : input[i - 1]!;
      const b = input[i]!;
      this.out[this.n++] = a + (b - a) * frac;
      if (this.n === FRAME) this.flush();
      this.pos += this.step;
    }
    this.pos -= input.length;
    this.prev = input[input.length - 1]!;
    return true;
  }

  private flush(): void {
    let sum = 0;
    for (const v of this.out) sum += v * v;
    const report: MicReport = { type: "frame", samples: this.out, rms: Math.sqrt(sum / FRAME) };
    this.port.postMessage(report, [this.out.buffer]);
    this.out = new Float32Array(FRAME);
    this.n = 0;
  }
}

registerProcessor("mic-capture", MicCaptureProcessor);
