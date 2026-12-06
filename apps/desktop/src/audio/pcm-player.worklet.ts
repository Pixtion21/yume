/// <reference lib="webworker" />
import { PlayerCore, type PlayerEvent } from "./player-core";

// Minimal AudioWorklet globals (not in TypeScript's DOM lib).
declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

export type WorkletCommand =
  | { type: "push"; samples: Float32Array }
  | { type: "end" }
  | { type: "stop" };

export type WorkletReport =
  | { type: "event"; event: PlayerEvent; buffered: number }
  /** Playback clock: samples of the current stream played, at context time `at` (seconds). */
  | { type: "pos"; played: number; at: number };

const POS_EVERY = 4; // render quanta (~21 ms at 24 kHz)

class PcmPlayerProcessor extends AudioWorkletProcessor {
  private readonly core = new PlayerCore({ sampleRate });
  private quanta = 0;
  private lastPlayed = -1;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<WorkletCommand>) => {
      const cmd = e.data;
      if (cmd.type === "push") this.core.push(cmd.samples);
      else if (cmd.type === "end") this.core.end();
      else this.core.stop();
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const channel = outputs[0]?.[0];
    if (!channel) return true;
    for (const event of this.core.render(channel)) {
      const report: WorkletReport = { type: "event", event, buffered: this.core.buffered };
      this.port.postMessage(report);
    }
    if (++this.quanta % POS_EVERY === 0 && this.core.played !== this.lastPlayed) {
      this.lastPlayed = this.core.played;
      const report: WorkletReport = { type: "pos", played: this.core.played, at: currentTime + channel.length / sampleRate };
      this.port.postMessage(report);
    }
    // Mono source: copy to any further output channels.
    for (let c = 1; c < (outputs[0]?.length ?? 0); c++) outputs[0]![c]!.set(channel);
    return true;
  }
}

registerProcessor("pcm-player", PcmPlayerProcessor);
