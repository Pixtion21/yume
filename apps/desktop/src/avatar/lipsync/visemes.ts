/**
 * Character-timed mouth shapes from the TTS alignment.
 *
 * ElevenLabs tells us when each character is spoken. Letters are a rough
 * stand-in for phonemes, but for a 2-parameter mouth (open + form) they are
 * enough: vowels set the shape, closures (m/b/p) shut the lips, and the
 * shapes are cross-faded so the mouth glides instead of snapping.
 */
export interface MouthShape {
  /** 0 closed .. 1 wide open */
  open: number;
  /** -1 rounded (o/u) .. 1 wide (i/e smile) */
  form: number;
}

const REST: MouthShape = { open: 0, form: 0 };

const VOWELS: Record<string, MouthShape> = {
  a: { open: 0.9, form: 0.15 },
  e: { open: 0.55, form: 0.6 },
  i: { open: 0.35, form: 0.95 },
  y: { open: 0.35, form: 0.8 },
  o: { open: 0.7, form: -0.65 },
  u: { open: 0.35, form: -0.9 },
  w: { open: 0.25, form: -0.9 },
};

const CLOSED = new Set(["m", "b", "p"]);
const LIP_TEETH = new Set(["f", "v"]);

export function charToShape(ch: string): MouthShape | null {
  const c = ch.toLowerCase();
  const v = VOWELS[c];
  if (v) return v;
  if (CLOSED.has(c)) return { open: 0, form: 0 };
  if (LIP_TEETH.has(c)) return { open: 0.12, form: 0.2 };
  if (/[a-z]/.test(c)) return { open: 0.28, form: 0.25 }; // other consonants: slightly parted
  if (/\p{L}/u.test(ch)) return { open: 0.45, form: 0.1 }; // non-latin letters: generic open
  return null; // spaces, punctuation: rest
}

interface Key {
  startMs: number;
  endMs: number;
  shape: MouthShape;
}

/** Cross-fade time between neighbouring shapes. */
const BLEND_MS = 45;

export class VisemeTrack {
  private keys: Key[] = [];
  private cursor = 0;

  /** Add one alignment chunk; `offsetMs` is where that chunk's audio starts in the stream. */
  add(chars: string[], startMs: number[], durMs: number[], offsetMs: number): void {
    for (let i = 0; i < chars.length; i++) {
      const shape = charToShape(chars[i]!);
      if (!shape) continue;
      const s = offsetMs + startMs[i]!;
      this.keys.push({ startMs: s, endMs: s + Math.max(20, durMs[i]!), shape });
    }
    this.keys.sort((a, b) => a.startMs - b.startMs);
    this.cursor = 0;
  }

  get endMs(): number {
    return this.keys.length ? this.keys[this.keys.length - 1]!.endMs : 0;
  }

  /** Mouth shape at time `ms` of the stream, or null if no alignment covers it. */
  sample(ms: number): MouthShape | null {
    const keys = this.keys;
    if (!keys.length || ms < keys[0]!.startMs - BLEND_MS || ms > this.endMs + BLEND_MS * 2) return null;
    // Playback only moves forward; keep a cursor to stay O(1) per frame.
    if (this.cursor >= keys.length || keys[this.cursor]!.startMs > ms) this.cursor = 0;
    while (this.cursor + 1 < keys.length && keys[this.cursor + 1]!.startMs <= ms) this.cursor++;

    const cur = keys[this.cursor]!;
    if (ms < cur.startMs) return mix(REST, cur.shape, 1 - (cur.startMs - ms) / BLEND_MS);
    const next = keys[this.cursor + 1];
    if (ms > cur.endMs) {
      // Gap (space/punctuation): close toward rest, or glide into the next shape.
      const target = next && next.startMs - ms < BLEND_MS ? next.shape : REST;
      return mix(cur.shape, target, Math.min(1, (ms - cur.endMs) / BLEND_MS));
    }
    if (next && cur.endMs - ms < BLEND_MS / 2 && next.startMs - cur.endMs < BLEND_MS) {
      return mix(cur.shape, next.shape, 1 - (cur.endMs - ms) / (BLEND_MS / 2) / 2);
    }
    return cur.shape;
  }

  reset(): void {
    this.keys = [];
    this.cursor = 0;
  }
}

function mix(a: MouthShape, b: MouthShape, t: number): MouthShape {
  const k = Math.min(1, Math.max(0, t));
  return { open: a.open + (b.open - a.open) * k, form: a.form + (b.form - a.form) * k };
}
