/**
 * Facial expressions as small, model-agnostic parameter offsets, blended in
 * and out smoothly. Using standard Cubism parameter IDs (rather than a
 * model's own .exp3 files) keeps the mouth free for lip-sync and works for
 * any model that follows the standard naming.
 */
export type ExpressionName = "neutral" | "smile" | "sleepy" | "surprised" | "shy" | "concerned";

export interface ExpressionDef {
  /** Added to the parameter. */
  add?: Record<string, number>;
  /** Multiplies the parameter (1 = unchanged). */
  mul?: Record<string, number>;
  /** Bias for mouth form (-1 round .. 1 smile), mixed with visemes. */
  mouthForm?: number;
}

export const EXPRESSIONS: Record<ExpressionName, ExpressionDef> = {
  neutral: {},
  smile: {
    add: { ParamEyeLSmile: 0.7, ParamEyeRSmile: 0.7, ParamBrowLY: 0.2, ParamBrowRY: 0.2 },
    mul: { ParamEyeLOpen: 0.85, ParamEyeROpen: 0.85 },
    mouthForm: 0.8,
  },
  sleepy: {
    add: { ParamBrowLY: -0.25, ParamBrowRY: -0.25, ParamAngleZ: 4 },
    mul: { ParamEyeLOpen: 0.55, ParamEyeROpen: 0.55 },
    mouthForm: 0.2,
  },
  surprised: {
    add: { ParamBrowLY: 0.8, ParamBrowRY: 0.8 },
    mul: { ParamEyeLOpen: 1.45, ParamEyeROpen: 1.45 },
    mouthForm: -0.4,
  },
  shy: {
    add: { ParamTere: 1, ParamCheek: 1, ParamAngleY: -8, ParamEyeBallY: -0.35, ParamBrowLY: -0.2, ParamBrowRY: -0.2 },
    mul: { ParamEyeLOpen: 0.85, ParamEyeROpen: 0.85 },
    mouthForm: 0.35,
  },
  concerned: {
    add: {
      ParamBrowLY: -0.4,
      ParamBrowRY: -0.4,
      ParamBrowLForm: -0.7,
      ParamBrowRForm: -0.7,
      ParamBrowLAngle: 0.35,
      ParamBrowRAngle: 0.35,
      ParamAngleY: -3,
    },
    mouthForm: -0.4,
  },
};

export function isExpression(name: string): name is ExpressionName {
  return name in EXPRESSIONS;
}

const FADE_MS = 350;
/** After this long without a new tag, drift back to the resting face. */
const HOLD_MS = 6000;

export interface BlendedExpression {
  add: Record<string, number>;
  mul: Record<string, number>;
  mouthForm: number;
}

/** Cross-fades between expressions over time. Pure: callers pass the clock. */
export class ExpressionBlender {
  private from: ExpressionName = "neutral";
  private to: ExpressionName = "neutral";
  private changedAt = -Infinity;

  constructor(private readonly resting: ExpressionName = "neutral") {
    this.from = this.to = resting;
  }

  set(name: ExpressionName, nowMs: number): void {
    if (name === this.to) {
      this.changedAt = nowMs - FADE_MS; // refresh the hold without re-fading
      return;
    }
    this.from = this.current(nowMs);
    this.to = name;
    this.changedAt = nowMs;
  }

  /** Return to the resting face (e.g. when she stops talking). */
  relax(nowMs: number): void {
    if (this.to !== this.resting) this.set(this.resting, nowMs);
  }

  get target(): ExpressionName {
    return this.to;
  }

  sample(nowMs: number): BlendedExpression {
    if (this.to !== this.resting && nowMs - this.changedAt > HOLD_MS) this.set(this.resting, nowMs);
    const t = ease(Math.min(1, Math.max(0, (nowMs - this.changedAt) / FADE_MS)));
    const a = EXPRESSIONS[this.from];
    const b = EXPRESSIONS[this.to];
    const add: Record<string, number> = {};
    const mul: Record<string, number> = {};
    for (const id of keys(a.add, b.add)) add[id] = (a.add?.[id] ?? 0) * (1 - t) + (b.add?.[id] ?? 0) * t;
    for (const id of keys(a.mul, b.mul)) mul[id] = (a.mul?.[id] ?? 1) * (1 - t) + (b.mul?.[id] ?? 1) * t;
    return { add, mul, mouthForm: (a.mouthForm ?? 0) * (1 - t) + (b.mouthForm ?? 0) * t };
  }

  private current(nowMs: number): ExpressionName {
    // Mid-fade, treat whichever side dominates as the new starting point.
    return (nowMs - this.changedAt) / FADE_MS < 0.5 ? this.from : this.to;
  }
}

function keys(a?: Record<string, number>, b?: Record<string, number>): Set<string> {
  return new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
}

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}
