import workletUrl from "./mic-capture.worklet.ts?worker&url";
import type { MicReport } from "./mic-capture.worklet";
import { floatToPcm16 } from "./pcm16";

export type MicFrameHandler = (pcm16: Uint8Array<ArrayBuffer>, rms: number) => void;

/**
 * Microphone at 16 kHz mono PCM16, delivered in 20 ms frames.
 * Echo cancellation keeps Yume's own voice from being heard as the user
 * (important for interrupting her and for hands-free mode).
 */
export class Microphone {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private opening: Promise<void> | null = null;

  constructor(private readonly onFrame: MicFrameHandler) {}

  get isOpen(): boolean {
    return this.ctx !== null;
  }

  /** Opens the device (first call may show a permission prompt). Idempotent. */
  open(): Promise<void> {
    this.opening ??= this.doOpen().catch((e: unknown) => {
      this.opening = null;
      throw e;
    });
    return this.opening;
  }

  close(): void {
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.ctx = this.stream = this.node = null;
    this.opening = null;
  }

  private async doOpen(): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const ctx = new AudioContext({ latencyHint: "interactive" });
    await ctx.audioWorklet.addModule(workletUrl);
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "mic-capture", { numberOfOutputs: 0 });
    node.port.onmessage = (e: MessageEvent<MicReport>) => this.onFrame(floatToPcm16(e.data.samples), e.data.rms);
    src.connect(node);
    if (ctx.state !== "running") await ctx.resume().catch(() => {});
    this.ctx = ctx;
    this.stream = stream;
    this.node = node;
  }
}
