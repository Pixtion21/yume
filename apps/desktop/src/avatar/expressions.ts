/**
 * Facial expressions as small, model-agnostic parameter offsets, blended in
 * and out smoothly. Using standard Cubism parameter IDs (rather than a
 * model's own .exp3 files) keeps the mouth free for lip-sync and works for
 * any model that follows the standard naming.
 */
export type ExpressionName =
  | "neutral" | "smile" | "sleepy" | "surprised" | "shy" | "concerned"
  | "sad" | "pouty" | "laugh" | "excited" | "embarrassed";

/** Small drawn extras layered over the face, each 0..1. "bounce" is motion, not a drawing. */
export const EFFECTS = ["tear", "sparkle", "sweat", "anger", "bounce"] as const;
export type EffectName = (typeof EFFECTS)[number];
export type Effects = Record<EffectName, number>;
export const NO_EFFECTS: Effects = { tear: 0, sparkle: 0, sweat: 0, anger: 0, bounce: 0 };

export interface ExpressionDef {
  /** Added to the parameter. */
  add?: Record<string, number>;
  /** Multiplies the parameter (1 = unchanged). */
  mul?: Record<string, number>;
  /** Bias for mouth form (-1 round .. 1 smile), mixed with visemes. */
  mouthForm?: number;
  effects?: Partial<Effects>;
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
    effects: { sweat: 0.45 },
  },
  sad: {
    add: {
      ParamBrowLY: -0.3,
      ParamBrowRY: -0.3,
      ParamBrowLForm: -0.6,
      ParamBrowRForm: -0.6,
      ParamBrowLAngle: 0.45,
      ParamBrowRAngle: 0.45,
      ParamEyeBallY: -0.5,
      ParamAngleY: -5,
    },
    mul: { ParamEyeLOpen: 0.78, ParamEyeROpen: 0.78 },
    mouthForm: -0.7,
    effects: { tear: 1 },
  },
  pouty: {
    // Brows pinched down at the inner ends, cheeks puffed, a little huff.
    add: { ParamBrowLY: -0.25, ParamBrowRY: -0.25, ParamBrowLAngle: -0.3, ParamBrowRAngle: -0.3, ParamCheek: 0.55, ParamAngleZ: -3 },
    mul: { ParamEyeLOpen: 0.85, ParamEyeROpen: 0.85 },
    mouthForm: -0.8,
    effects: { anger: 1 },
  },
  laugh: {
    // Eyes squeezed into ^ ^ arcs, a wide smile, a little bounce.
    add: { ParamEyeLSmile: 1, ParamEyeRSmile: 1, ParamBrowLY: 0.35, ParamBrowRY: 0.35, ParamAngleZ: 2 },
    mul: { ParamEyeLOpen: 0.08, ParamEyeROpen: 0.08 },
    mouthForm: 1,
    effects: { bounce: 1 },
  },
  excited: {
    add: { ParamEyeLSmile: 0.3, ParamEyeRSmile: 0.3, ParamBrowLY: 0.5, ParamBrowRY: 0.5 },
    mul: { ParamEyeLOpen: 1.15, ParamEyeROpen: 1.15 },
    mouthForm: 0.9,
    effects: { sparkle: 1, bounce: 0.5 },
  },
  embarrassed: {
    add: {
      ParamTere: 1,
      ParamCheek: 1,
      ParamAngleY: -6,
      ParamEyeBallY: -0.25,
      ParamBrowLAngle: 0.25,
      ParamBrowRAngle: 0.25,
    },
    mul: { ParamEyeLOpen: 0.9, ParamEyeROpen: 0.9 },
    mouthForm: -0.2,
    effects: { sweat: 1 },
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
  effects: Effects;
}

/** An expression at partial strength (0 = neutral, 1 = as defined). */
export function scaleExpression(def: ExpressionDef, weight: number, effectWeight = weight): ExpressionDef {
  const scaleRec = (r: Record<string, number> | undefined, fn: (v: number) => number) =>
    r && Object.fromEntries(Object.entries(r).map(([k, v]) => [k, fn(v)]));
  return {
    add: scaleRec(def.add, (v) => v * weight),
    mul: scaleRec(def.mul, (v) => 1 + (v - 1) * weight),
    mouthForm: (def.mouthForm ?? 0) * weight,
    effects: scaleRec(def.effects, (v) => v * effectWeight) as Partial<Effects> | undefined,
  };
}

/** Cross-fades between expressions over time. Pure: callers pass the clock. */
export class ExpressionBlender {
  private from: ExpressionDef;
  private to: ExpressionDef;
  private toName: ExpressionName;
  private changedAt = -Infinity;
  /** The face she relaxes back to, at partial strength: her mood's face. */
  private restingName: ExpressionName;
  private restingDef: ExpressionDef;

  constructor(resting: ExpressionName = "neutral") {
    this.restingName = this.toName = resting;
    this.restingDef = this.from = this.to = EXPRESSIONS[resting];
  }

  set(name: ExpressionName, nowMs: number): void {
    if (name === this.toName && this.to === EXPRESSIONS[name]) {
      this.changedAt = nowMs - FADE_MS; // refresh the hold without re-fading
      return;
    }
    this.fadeTo(name, EXPRESSIONS[name], nowMs);
  }

  /**
   * Change the resting face (her mood) to `name` at `weight` 0..1; drawn effects
   * use `effectWeight`. If she is resting now, she eases into the new face.
   */
  setResting(name: ExpressionName, weight: number, nowMs: number, effectWeight = weight): void {
    const resting = this.isResting;
    this.restingName = name;
    this.restingDef = weight >= 1 && effectWeight >= 1 ? EXPRESSIONS[name] : scaleExpression(EXPRESSIONS[name], weight, effectWeight);
    if (resting) this.fadeTo(name, this.restingDef, nowMs);
  }

  /** Return to the resting face (e.g. when she stops talking). */
  relax(nowMs: number): void {
    if (!this.isResting) this.fadeTo(this.restingName, this.restingDef, nowMs);
  }

  get target(): ExpressionName {
    return this.toName;
  }

  private get isResting(): boolean {
    return this.to === this.restingDef;
  }

  sample(nowMs: number): BlendedExpression {
    if (!this.isResting && nowMs - this.changedAt > HOLD_MS) this.relax(nowMs);
    const t = ease(Math.min(1, Math.max(0, (nowMs - this.changedAt) / FADE_MS)));
    return mix(this.from, this.to, t);
  }

  private fadeTo(name: ExpressionName, def: ExpressionDef, nowMs: number): void {
    const t = ease(Math.min(1, Math.max(0, (nowMs - this.changedAt) / FADE_MS)));
    // Start from wherever the face is now, so a change mid-fade doesn't jump.
    this.from = t >= 1 ? this.to : t <= 0 ? this.from : toDef(mix(this.from, this.to, t));
    this.to = def;
    this.toName = name;
    this.changedAt = nowMs;
  }
}

function mix(a: ExpressionDef, b: ExpressionDef, t: number): BlendedExpression {
  const add: Record<string, number> = {};
  const mul: Record<string, number> = {};
  for (const id of keys(a.add, b.add)) add[id] = (a.add?.[id] ?? 0) * (1 - t) + (b.add?.[id] ?? 0) * t;
  for (const id of keys(a.mul, b.mul)) mul[id] = (a.mul?.[id] ?? 1) * (1 - t) + (b.mul?.[id] ?? 1) * t;
  const effects = { ...NO_EFFECTS };
  for (const e of EFFECTS) effects[e] = (a.effects?.[e] ?? 0) * (1 - t) + (b.effects?.[e] ?? 0) * t;
  return { add, mul, mouthForm: (a.mouthForm ?? 0) * (1 - t) + (b.mouthForm ?? 0) * t, effects };
}

function toDef(b: BlendedExpression): ExpressionDef {
  return { add: b.add, mul: b.mul, mouthForm: b.mouthForm, effects: b.effects };
}

function keys(a?: Record<string, number>, b?: Record<string, number>): Set<string> {
  return new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
}

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}
