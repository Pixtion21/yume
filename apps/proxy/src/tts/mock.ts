import type { TtsCallbacks, TtsProvider, TtsSession } from "./provider";

/**
 * Offline stand-in for TTS: after a fixed "first byte" delay per chunk, emits a
 * soft breathy noise burst (~55 ms per character) with evenly spaced alignment.
 * Lets the whole pipeline and the latency harness run without provider keys.
 */
export class MockTts implements TtsProvider {
  readonly sampleRate = 24_000;

  constructor(private readonly opts: { firstByteMs?: number; msPerChar?: number } = {}) {}

  open(cb: TtsCallbacks): TtsSession {
    const firstByteMs = this.opts.firstByteMs ?? 150;
    const msPerChar = this.opts.msPerChar ?? 55;
    let chain = Promise.resolve();
    let aborted = false;
    const timers = new Set<NodeJS.Timeout>();
    const delay = (ms: number) =>
      new Promise<void>((r) => {
        const t = setTimeout(() => {
          timers.delete(t);
          r();
        }, ms);
        timers.add(t);
      });

    return {
      send: (text) => {
        chain = chain.then(async () => {
          await delay(firstByteMs);
          if (aborted) return;
          const chars = [...text];
          const samples = Math.round((chars.length * msPerChar * this.sampleRate) / 1000);
          cb.onAudio(breathyNoise(samples), {
            chars,
            startMs: chars.map((_, i) => i * msPerChar),
            durMs: chars.map(() => msPerChar),
          });
        });
      },
      end: () => {
        chain = chain.then(() => {
          if (!aborted) cb.onDone();
        });
      },
      abort: () => {
        aborted = true;
        for (const t of timers) clearTimeout(t);
        timers.clear();
      },
    };
  }
}

function breathyNoise(samples: number): Buffer {
  const buf = Buffer.alloc(samples * 2);
  let lp = 0;
  for (let i = 0; i < samples; i++) {
    lp = lp * 0.6 + (Math.random() * 2 - 1) * 0.4;
    const env = Math.sin((Math.PI * i) / samples);
    buf.writeInt16LE(Math.round(lp * env * 2500), i * 2);
  }
  return buf;
}
