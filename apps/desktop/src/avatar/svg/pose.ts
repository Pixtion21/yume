import type { BlendedExpression, Effects, ExpressionName } from "../expressions";
import type { MoodName } from "../../shared/mood";
import { MOUTH_CENTER } from "./character";

/**
 * A resting mood layered under everything else: heavy lids, a head tilted
 * toward the listener, a faint blush, slower idle motion.
 */
export interface Mood {
  /** 0 = wide awake, 1 = eyes nearly shut. Blinks still happen on top. */
  sleepy: number;
  /** Head tilt in degrees; positive leans toward the screen's right. */
  tilt: number;
  /** 0..1 resting blush. */
  blush: number;
  /** Multiplier on idle motion speed (1 = normal). */
  idleSpeed: number;
}

export const ASMR_MOOD: Mood = { sleepy: 0.15, tilt: 5, blush: 0.35, idleSpeed: 0.6 };

/** Her resting posture for each lasting mood, at full intensity. Calm is the ASMR default. */
export const MOOD_POSES: Record<MoodName, Mood> = {
  calm: ASMR_MOOD,
  happy: { sleepy: 0.05, tilt: 7, blush: 0.45, idleSpeed: 0.85 },
  excited: { sleepy: 0, tilt: 3, blush: 0.5, idleSpeed: 1.25 },
  sad: { sleepy: 0.3, tilt: 2, blush: 0.2, idleSpeed: 0.45 },
  sleepy: { sleepy: 0.45, tilt: 9, blush: 0.3, idleSpeed: 0.4 },
  shy: { sleepy: 0.15, tilt: 8, blush: 0.8, idleSpeed: 0.6 },
  worried: { sleepy: 0.05, tilt: 3, blush: 0.25, idleSpeed: 0.8 },
};

/** The face she relaxes back to in each mood (drawn at partial strength). */
export const MOOD_FACE: Record<MoodName, ExpressionName> = {
  calm: "neutral",
  happy: "smile",
  excited: "excited",
  sad: "sad",
  sleepy: "sleepy",
  shy: "shy",
  worried: "concerned",
};

/** Calm blended toward `name`'s posture by intensity 0..1. */
export function moodPose(name: MoodName, intensity: number): Mood {
  return lerpMood(ASMR_MOOD, MOOD_POSES[name], clamp(intensity, 0, 1));
}

export function lerpMood(a: Mood, b: Mood, t: number): Mood {
  const l = (x: number, y: number) => x + (y - x) * t;
  return { sleepy: l(a.sleepy, b.sleepy), tilt: l(a.tilt, b.tilt), blush: l(a.blush, b.blush), idleSpeed: l(a.idleSpeed, b.idleSpeed) };
}

/**
 * How strongly her resting face and its drawn effects show for a mood intensity.
 * The face stays subtle; effects like a tear only appear when the feeling is strong.
 */
export function restingWeights(intensity: number): { face: number; effects: number } {
  const i = clamp(intensity, 0, 1);
  return { face: i * 0.6, effects: clamp((i - 0.6) / 0.4, 0, 1) * 0.8 };
}

export interface PoseInput {
  timeSec: number;
  /** 0 (shut) .. 1 (open) from the blink cycle. */
  blink: number;
  /** Gaze, -1..1 each (x right, y up), already smoothed. */
  lookX: number;
  lookY: number;
  mouthOpen: number;
  mouthForm: number;
  expr: BlendedExpression;
  mood: Mood;
  speaking: boolean;
}

export interface Pose {
  /** 0..1 how open the eyes are (after mood, expression, blink). */
  eyeOpen: number;
  /** 0..1 how much the eyes curve into a smile. */
  eyeSmile: number;
  /** 0..1 how far the lower lids rise (smiling cheeks). */
  lowerLid: number;
  /** Iris size multiplier; shrinks a little when the eyes go wide. */
  irisScale: number;
  irisX: number;
  irisY: number;
  browY: number;
  browAngle: number;
  headTilt: number;
  headX: number;
  headY: number;
  hairLag: number;
  breathe: number;
  blush: number;
  mouthPath: string;
  /** Drawn extras (tear, sparkle, sweat, anger), 0..1 each. */
  effects: Effects;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Everything the renderer needs for one frame. Pure, so it can be tested. */
export function computePose(i: PoseInput): Pose {
  const { expr, mood } = i;
  const add = (id: string) => expr.add[id] ?? 0;
  const mul = (id: string) => expr.mul[id] ?? 1;
  const idle = i.speaking ? 1 : mood.idleSpeed;
  const t = i.timeSec;

  const eyeSmile = clamp(add("ParamEyeLSmile"), 0, 1);
  // Smiling narrows the eyes from below (cheeks) more than from above.
  const eyeOpen = clamp((1 - mood.sleepy) * mul("ParamEyeLOpen") * i.blink * (1 - eyeSmile * 0.45), 0, 1.4);

  const sway = Math.sin(t * idle * 0.9) * 1.2 + Math.sin(t * idle * 0.37) * 0.8;
  const headTilt = mood.tilt + add("ParamAngleZ") * 0.8 + i.lookX * 3 + sway;
  // Looking down (shy) = positive y in screen space.
  // Laughing and excitement add a quick little bounce.
  const bounce = Math.abs(Math.sin(t * 9)) * expr.effects.bounce * 2.2;
  const headY = -add("ParamAngleY") * 0.5 - i.lookY * 2 - bounce;
  const headX = i.lookX * 4;

  return {
    eyeOpen,
    eyeSmile,
    lowerLid: clamp(eyeSmile * 1.1 + add("ParamCheek") * 0.15, 0, 1),
    irisScale: eyeOpen > 1 ? Math.max(0.82, 1 - (eyeOpen - 1) * 0.6) : 1,
    irisX: clamp(i.lookX * 4, -4.5, 4.5),
    irisY: clamp(-i.lookY * 2.5 - add("ParamEyeBallY") * 3, -3, 3.5),
    browY: -(add("ParamBrowLY") * 9),
    // Negative tilts the inner end of each brow up (worried); positive, down.
    browAngle: clamp(-add("ParamBrowLAngle") * 24 + add("ParamBrowLForm") * 8, -16, 16),
    headTilt,
    headX,
    headY,
    hairLag: headTilt * 0.6,
    breathe: Math.sin(t * idle * ((2 * Math.PI) / 4.2)),
    blush: clamp(Math.max(mood.blush, add("ParamTere"), add("ParamCheek")), 0, 1),
    mouthPath: mouthPath(i.mouthOpen, clamp(i.mouthForm + expr.mouthForm * 0.7, -1, 1)),
    effects: expr.effects,
  };
}

/**
 * Mouth outline around MOUTH_CENTER. `open` 0..1, `form` -1 (round "o") .. 1 (wide smile).
 * Closed: a gentle curved line. Open: a soft filled shape whose width and
 * corner lift follow the form.
 */
export function mouthPath(open: number, form: number): string {
  const { x: cx, y: cy } = MOUTH_CENTER;
  const o = clamp(open, 0, 1);
  const f = clamp(form, -1, 1);
  const halfW = 7.5 + f * 3 - o * (f < 0 ? 2.5 : 0.5);
  const lift = f * (f < 0 ? 4 : 2.6); // corners up when smiling, down when troubled
  const h = o * 11;
  const l = (cx - halfW).toFixed(1);
  const r = (cx + halfW).toFixed(1);
  const corner = (cy - lift).toFixed(1);
  if (h < 1.2) {
    // Closed: just the lip line, curving into a smile or a small pout.
    return `M ${l} ${corner} Q ${cx} ${(cy + 2 + f * 2.2).toFixed(1)} ${r} ${corner}`;
  }
  const top = (cy - lift - h * 0.25).toFixed(1);
  const bottom = (cy - lift + h * 1.1).toFixed(1);
  return `M ${l} ${corner} Q ${cx} ${top} ${r} ${corner} Q ${cx} ${bottom} ${l} ${corner} Z`;
}

export interface ArmAngles {
  /** Degrees around the shoulder; positive swings the elbow outward. */
  upper: number;
  /** Degrees around the elbow; negative raises the hand. */
  fore: number;
  /** Degrees around the wrist. */
  hand: number;
}

/**
 * How raised her talking hand should be: 0 at rest; while speaking she lifts
 * it for a phrase, lowers it, lifts it again, on a slow irregular rhythm.
 */
export function gestureTarget(timeSec: number, speaking: boolean): number {
  if (!speaking) return 0;
  const wave = Math.sin(timeSec * 0.75 + 1) + 0.5 * Math.sin(timeSec * 1.9);
  return wave > -0.3 ? 1 : 0.15;
}

/**
 * Arm angles for both sides, each in its own mirrored frame. `lift` 0..1
 * raises the left hand (viewer's left) into a small open gesture; both arms
 * also move gently with breathing.
 */
export function armPose(timeSec: number, breathe: number, lift: number): { L: ArmAngles; R: ArmAngles } {
  const l = clamp(lift, 0, 1);
  const fidget = Math.sin(timeSec * 0.4) * 0.6;
  return {
    L: { upper: breathe * 0.5 + l * 5, fore: breathe * 0.4 + fidget - l * 24, hand: -l * 12 },
    R: { upper: breathe * 0.5, fore: breathe * 0.4 - fidget * 0.5 + l * 2, hand: l * 4 },
  };
}
