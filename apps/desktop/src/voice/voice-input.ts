import { MAX_VOICE_SECONDS } from "@whisper/protocol";
import { Microphone } from "../audio/mic";
import { send } from "../shared/events";
import { Vad } from "./vad";

const FRAME_MS = 20;
/** Audio kept from just before speech was detected, so first syllables aren't clipped. */
const PREROLL_FRAMES = 15; // 300 ms
/** Keep recording a moment after the key is released (people let go mid-word). */
const PTT_TAIL_MS = 200;
/** Push-to-talk presses shorter than this are treated as accidental. */
const MIN_PTT_MS = 250;

export interface VoiceTarget {
  readonly isSpeaking: boolean;
  beginVoice(): number | null;
  sendMic(turnId: number, seq: number, pcm16: Uint8Array): void;
  endVoice(turnId: number): void;
  cancelVoice(turnId: number): void;
}

/**
 * Turns microphone audio into voice turns, either while the push-to-talk key
 * is held or, in hands-free mode, whenever speech is detected. Starting to
 * talk interrupts Yume (barge-in).
 */
export class VoiceInput {
  private readonly mic: Microphone;
  private readonly vad = new Vad();
  private preroll: Uint8Array[] = [];
  private rec: { turnId: number; seq: number; startedAt: number; by: "ptt" | "vad"; frames: number } | null = null;
  private handsFree = false;
  private pttHeld = false;
  private tailTimer: ReturnType<typeof setTimeout> | undefined;
  /** Most recent input level, for the UI. */
  level = 0;
  onError: (message: string) => void = () => {};

  constructor(private readonly target: VoiceTarget) {
    this.mic = new Microphone((pcm, rms) => this.onFrame(pcm, rms));
  }

  /** Hands-free: how much louder than the room your voice must be. */
  setSensitivityRatio(ratio: number): void {
    this.vad.o.ratio = ratio;
  }

  get listening(): boolean {
    return this.rec !== null;
  }

  async setHandsFree(on: boolean): Promise<void> {
    this.handsFree = on;
    this.vad.reset();
    if (on) await this.openMic();
    else {
      if (this.rec?.by === "vad") this.finish();
      if (!this.pttHeld) this.mic.close(); // release the device (and Windows' mic indicator)
    }
    this.announce();
  }

  async pttDown(): Promise<void> {
    if (this.pttHeld) return;
    this.pttHeld = true;
    clearTimeout(this.tailTimer);
    if (!(await this.openMic()) || !this.pttHeld) return;
    if (this.rec?.by === "ptt") return; // released and re-pressed during the tail: keep going
    if (this.rec) this.finish(); // hands-free was already capturing; PTT takes over a fresh turn
    this.begin("ptt");
  }

  pttUp(): void {
    if (!this.pttHeld) return;
    this.pttHeld = false;
    const rec = this.rec;
    if (!rec || rec.by !== "ptt") return;
    this.tailTimer = setTimeout(() => {
      if (this.rec !== rec) return;
      if (performance.now() - rec.startedAt < MIN_PTT_MS + PTT_TAIL_MS) this.discard();
      else this.finish();
      if (!this.handsFree) this.mic.close();
    }, PTT_TAIL_MS);
  }

  dispose(): void {
    clearTimeout(this.tailTimer);
    this.mic.close();
  }

  private async openMic(): Promise<boolean> {
    try {
      await this.mic.open();
      return true;
    } catch (e) {
      this.pttHeld = false;
      this.handsFree = false;
      this.announce();
      const name = e instanceof DOMException ? e.name : "";
      this.onError(
        name === "NotAllowedError"
          ? "Microphone access was blocked. Allow it in Windows Settings › Privacy › Microphone."
          : name === "NotFoundError"
            ? "No microphone was found."
            : `Couldn't open the microphone (${e instanceof Error ? e.message : String(e)}).`,
      );
      return false;
    }
  }

  private onFrame(pcm: Uint8Array, rms: number): void {
    this.level = rms;
    if (this.rec) {
      this.target.sendMic(this.rec.turnId, this.rec.seq++, pcm);
      this.rec.frames++;
      if (this.rec.frames * FRAME_MS >= MAX_VOICE_SECONDS * 1000 - 500) this.finish();
    } else {
      this.preroll.push(pcm);
      if (this.preroll.length > PREROLL_FRAMES) this.preroll.shift();
    }

    if (!this.handsFree || this.rec?.by === "ptt") return;
    // While she talks, demand a clearly louder voice so her echo can't trigger a turn.
    this.vad.sensitivity = this.target.isSpeaking ? 2.5 : 1;
    const ev = this.vad.update(rms, FRAME_MS);
    if (ev === "start" && !this.rec) this.begin("vad");
    else if (ev === "end" && this.rec?.by === "vad") this.finish();
    else if (ev === "discard" && this.rec?.by === "vad") this.discard();
  }

  private begin(by: "ptt" | "vad"): void {
    const turnId = this.target.beginVoice();
    if (turnId === null) {
      this.onError("Not connected to the proxy.");
      return;
    }
    this.rec = { turnId, seq: 0, startedAt: performance.now(), by, frames: 0 };
    for (const f of this.preroll) this.target.sendMic(turnId, this.rec.seq++, f);
    this.preroll = [];
    this.announce();
  }

  private finish(): void {
    const rec = this.rec;
    if (!rec) return;
    this.rec = null;
    this.target.endVoice(rec.turnId);
    this.announce();
  }

  private discard(): void {
    const rec = this.rec;
    if (!rec) return;
    this.rec = null;
    this.target.cancelVoice(rec.turnId);
    this.announce();
  }

  private announce(): void {
    void send("session:listening", { listening: this.rec !== null, handsFree: this.handsFree });
  }
}
