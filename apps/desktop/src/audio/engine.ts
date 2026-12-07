import workletUrl from "./pcm-player.worklet.ts?worker&url";
import { pcm16ToFloat32, type PlayerEvent } from "./player-core";
import { bandLevel } from "../avatar/lipsync/envelope";
import type { WorkletCommand, WorkletReport } from "./pcm-player.worklet";

/**
 * Audio graph: AudioWorklet (jitter buffer + fades) → master gain (volume/mute) → analyser → speakers.
 *
 * The context runs at the stream's sample rate (24 kHz) so no resampling is needed
 * in JS; the browser resamples to the output device. The analyser feeds the
 * avatar's mouth, on the same clock as what is actually heard.
 */
export type Ear = "left" | "right" | "both";

export class VoicePlayer {
  private readonly levelBuf: Float32Array<ArrayBuffer>;
  private readonly specBuf: Float32Array<ArrayBuffer>;
  private listeners = new Set<(e: PlayerEvent) => void>();
  private volume = 1;
  private muted = false;
  private pos = { played: 0, at: 0 };
  private isPlaying = false;
  private spatial: { panner: PannerNode; gain: GainNode } | null = null;
  private ear: Ear = "both";

  private constructor(
    readonly ctx: AudioContext,
    private readonly node: AudioWorkletNode,
    private readonly master: GainNode,
    private readonly analyser: AnalyserNode,
  ) {
    this.levelBuf = new Float32Array(analyser.fftSize);
    this.specBuf = new Float32Array(analyser.frequencyBinCount);
    analyser.smoothingTimeConstant = 0.3;
    node.port.onmessage = (e: MessageEvent<WorkletReport>) => {
      const r = e.data;
      if (r.type === "pos") {
        this.pos = { played: r.played, at: r.at };
        return;
      }
      if (r.event === "playing") this.isPlaying = true;
      else if (r.event !== "underrun") {
        this.isPlaying = false;
        this.pos = { played: 0, at: 0 };
      } else this.isPlaying = false;
      for (const l of this.listeners) l(r.event);
    };
  }

  static async create(sampleRate: number): Promise<VoicePlayer> {
    const ctx = new AudioContext({ sampleRate, latencyHint: "interactive" });
    await ctx.audioWorklet.addModule(workletUrl);
    const node = new AudioWorkletNode(ctx, "pcm-player", { numberOfInputs: 0, outputChannelCount: [2] });
    const master = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    // Analyser taps the dry voice so lip-sync is unaffected by the spatial effect.
    node.connect(master).connect(analyser).connect(ctx.destination);
    const player = new VoicePlayer(ctx, node, master, analyser);
    // WebView2 is launched with autoplay allowed; resume defensively anyway.
    if (ctx.state !== "running") await ctx.resume().catch(() => {});
    return player;
  }

  onEvent(fn: (e: PlayerEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  push(pcm16: Uint8Array): void {
    if (this.ctx.state === "suspended") void this.ctx.resume();
    const samples = pcm16ToFloat32(pcm16);
    this.send({ type: "push", samples }, [samples.buffer]);
  }

  endStream(): void {
    this.send({ type: "end" });
  }

  /** Fade out (~60 ms) and drop anything queued. */
  stop(): void {
    this.send({ type: "stop" });
  }

  /**
   * Which ear she whispers into. "both" (the default) is plain centred audio;
   * "left"/"right" place the voice just beside that ear with an HRTF panner.
   * Only changed when the user asks for it (via an <ear:...> tag).
   */
  setEar(side: Ear): void {
    if (side === this.ear) return;
    this.ear = side;
    this.analyser.disconnect();
    this.spatial?.gain.disconnect();
    this.spatial = null;
    if (side === "both") {
      this.analyser.connect(this.ctx.destination);
      return;
    }
    const x = side === "right" ? 0.35 : -0.35;
    const panner = new PannerNode(this.ctx, {
      panningModel: "HRTF",
      distanceModel: "inverse",
      refDistance: 0.3,
      positionX: x,
      positionY: 0.05,
      positionZ: -0.15,
    });
    const gain = new GainNode(this.ctx, { gain: 1.25 }); // HRTF loses a little level
    this.analyser.connect(panner).connect(gain).connect(this.ctx.destination);
    this.spatial = { panner, gain };
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    this.applyGain();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyGain();
  }

  /** RMS of what is being heard right now (0..~1). */
  level(): number {
    this.analyser.getFloatTimeDomainData(this.levelBuf);
    let sum = 0;
    for (const v of this.levelBuf) sum += v * v;
    return Math.sqrt(sum / this.levelBuf.length);
  }

  /** Energy in the whisper band (breath noise, 1.5–6 kHz), RMS-comparable 0..1. */
  whisperBand(): number {
    this.analyser.getFloatFrequencyData(this.specBuf);
    return bandLevel(this.specBuf, this.ctx.sampleRate, this.analyser.fftSize, 1500, 6000);
  }

  /** True while voice audio is coming out (not idle or buffering). */
  get isActive(): boolean {
    return this.isPlaying;
  }

  /**
   * Milliseconds of the current stream the listener has actually heard:
   * worklet position, extrapolated between reports, minus output latency
   * (large on Bluetooth). Drives visemes and expression timing.
   */
  heardMs(extraLatencyMs = 0): number {
    let ms = (this.pos.played / this.ctx.sampleRate) * 1000;
    if (this.isPlaying) ms += Math.max(0, Math.min(60, (this.ctx.currentTime - this.pos.at) * 1000));
    return ms - this.outputLatency * 1000 - extraLatencyMs;
  }

  /** Seconds between a sample leaving the worklet and reaching the ear (BT headphones: large). */
  get outputLatency(): number {
    return (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0);
  }

  private applyGain(): void {
    const target = this.muted ? 0 : this.volume;
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
  }

  private send(cmd: WorkletCommand, transfer: Transferable[] = []): void {
    this.node.port.postMessage(cmd, transfer);
  }
}
