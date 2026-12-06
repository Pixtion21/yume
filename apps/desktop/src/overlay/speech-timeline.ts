import { VisemeTrack, type MouthShape } from "../avatar/lipsync/visemes";

/**
 * Everything timed against one reply's audio stream:
 *  - where each audio frame (by seq) starts, in ms of the stream,
 *  - character-timed mouth shapes from the TTS alignment,
 *  - expression changes, which arrive tagged with a character offset in the
 *    spoken text and are released when playback reaches that character.
 */
export class SpeechTimeline {
  private frameStartMs = new Map<number, number>();
  private totalMs = 0;
  private alignedChars = 0;
  /** Stream time of the alignment character with this index (filled as alignment arrives). */
  private charTimes: number[] = [];
  private pendingExpr: { name: string; atChar: number; atMs?: number }[] = [];
  readonly visemes = new VisemeTrack();

  constructor(private readonly sampleRate: number) {}

  /** Audio frame `seq` with `bytes` of PCM16 was queued for playback. */
  audio(seq: number, bytes: number): void {
    this.frameStartMs.set(seq, this.totalMs);
    this.totalMs += (bytes / 2 / this.sampleRate) * 1000;
  }

  alignment(seq: number, chars: string[], startMs: number[], durMs: number[]): void {
    let offset = this.frameStartMs.get(seq) ?? this.totalMs;
    // Times are normally relative to the chunk; if they already look absolute, don't add the offset twice.
    if (offset > 500 && startMs.length && startMs[0]! >= offset - 80) offset = 0;
    this.visemes.add(chars, startMs, durMs, offset);
    for (let i = 0; i < chars.length; i++) this.charTimes[this.alignedChars + i] = offset + startMs[i]!;
    this.alignedChars += chars.length;
    this.resolveExpressions();
  }

  expression(name: string, atChar: number): void {
    this.pendingExpr.push({ name, atChar });
    this.resolveExpressions();
  }

  /** Expressions whose moment has been reached by `heardMs`; each is returned once. */
  dueExpressions(heardMs: number): string[] {
    const due: string[] = [];
    this.pendingExpr = this.pendingExpr.filter((e) => {
      if (e.atMs !== undefined && e.atMs <= heardMs) {
        due.push(e.name);
        return false;
      }
      return true;
    });
    return due;
  }

  /** Release any expression still waiting (e.g. alignment never covered it). */
  flushExpressions(): string[] {
    const all = this.pendingExpr.map((e) => e.name);
    this.pendingExpr = [];
    return all;
  }

  mouth(heardMs: number): MouthShape | null {
    return this.visemes.sample(heardMs);
  }

  private resolveExpressions(): void {
    for (const e of this.pendingExpr) {
      if (e.atMs !== undefined) continue;
      if (e.atChar === 0) e.atMs = 0;
      // Alignment chars can drift slightly from LLM text (TTS normalises numbers etc.); clamp.
      else if (e.atChar < this.alignedChars) e.atMs = this.charTimes[e.atChar];
    }
  }
}
