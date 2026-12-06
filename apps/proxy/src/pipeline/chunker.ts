/**
 * Splits a streaming LLM reply into TTS-sized chunks.
 *
 * Latency vs. prosody: the FIRST chunk is cut early (first clause boundary) so
 * audio starts fast; later chunks wait for sentence boundaries so the voice
 * keeps natural intonation. A boundary only counts once the whitespace after
 * the punctuation has arrived, so "3.14" or "e.g." mid-stream isn't split.
 */
export interface ChunkerOptions {
  /** First chunk: cut at the first clause/sentence boundary at or beyond this length. */
  firstMinChars: number;
  /** First chunk: force a cut (at a word boundary) once the buffer reaches this length. */
  firstMaxChars: number;
  /** Later chunks: cut at the first sentence boundary at or beyond this length. */
  minChars: number;
  /** Later chunks: with no sentence boundary yet, fall back to a clause boundary past this length. */
  softMaxChars: number;
  /** Later chunks: force a cut at a word boundary at this length. */
  hardMaxChars: number;
}

export const DEFAULT_CHUNKER_OPTIONS: ChunkerOptions = {
  firstMinChars: 12,
  firstMaxChars: 60,
  minChars: 40,
  softMaxChars: 120,
  hardMaxChars: 200,
};

const SENTENCE_END = /[.!?…。！？]+["'”’)\]]*\s+/g;
const CLAUSE_END = /(?:[.!?…。！？]+["'”’)\]]*|[,;:—–、，])\s+/g;

export class Chunker {
  private buf = "";
  private emitted = 0;
  private readonly opts: ChunkerOptions;

  constructor(opts: Partial<ChunkerOptions> = {}) {
    this.opts = { ...DEFAULT_CHUNKER_OPTIONS, ...opts };
  }

  get chunksEmitted(): number {
    return this.emitted;
  }

  push(text: string): string[] {
    this.buf += text;
    const out: string[] = [];
    for (;;) {
      const cut = this.findCut();
      if (cut <= 0) break;
      const chunk = this.buf.slice(0, cut).trim();
      this.buf = this.buf.slice(cut);
      if (chunk) {
        this.emitted++;
        out.push(chunk);
      }
    }
    return out;
  }

  /** Returns whatever is left (end of the LLM stream). */
  flush(): string | null {
    const rest = this.buf.trim();
    this.buf = "";
    if (!rest) return null;
    this.emitted++;
    return rest;
  }

  private findCut(): number {
    const o = this.opts;
    const first = this.emitted === 0;
    const len = this.buf.length;

    if (first) {
      const at = firstBoundaryAtOrAfter(this.buf, CLAUSE_END, o.firstMinChars);
      if (at > 0) return at;
      if (len >= o.firstMaxChars) return wordCut(this.buf, o.firstMaxChars, o.firstMinChars);
      return -1;
    }

    const sentence = firstBoundaryAtOrAfter(this.buf, SENTENCE_END, o.minChars);
    if (sentence > 0 && sentence <= o.hardMaxChars) return sentence;
    if (len >= o.softMaxChars) {
      const clause = lastBoundaryWithin(this.buf, CLAUSE_END, o.minChars, o.hardMaxChars);
      if (clause > 0) return clause;
    }
    if (len >= o.hardMaxChars) return wordCut(this.buf, o.hardMaxChars, o.minChars);
    return -1;
  }
}

/** End index of the first boundary match whose end is >= min, or -1. */
function firstBoundaryAtOrAfter(s: string, re: RegExp, min: number): number {
  re.lastIndex = 0;
  for (const m of s.matchAll(re)) {
    const end = m.index + m[0].length;
    if (end >= min) return end;
  }
  return -1;
}

/** End index of the last boundary match with min <= end <= max, or -1. */
function lastBoundaryWithin(s: string, re: RegExp, min: number, max: number): number {
  let best = -1;
  for (const m of s.matchAll(re)) {
    const end = m.index + m[0].length;
    if (end > max) break;
    if (end >= min) best = end;
  }
  return best;
}

/** Cut just after the last space at or before `max` (but not before `min`), else hard at max. */
function wordCut(s: string, max: number, min: number): number {
  const space = s.lastIndexOf(" ", max);
  return space >= min ? space + 1 : max;
}
