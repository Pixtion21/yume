import type { AvatarAdapter, Rect } from "../AvatarAdapter";
import { ExpressionBlender, isExpression } from "../expressions";
import {
  CHARACTER_BOUNDS, CHARACTER_SVG, ELBOW, EYE_CLOSED, EYE_CLOSED_SMILE, FACE_CENTER, HEAD_PIVOT,
  PONYTAIL_PIVOT, SHOULDER, VIEWBOX, WRIST, eyeLid, eyeLowLid,
} from "./character";
import { ASMR_MOOD, armPose, computePose, gestureTarget, lerpMood, MOOD_FACE, moodPose, restingWeights, type Mood } from "./pose";
import type { MoodName } from "../../shared/mood";
import { ANGER_AT, SPARKLES_AT, SWEAT_AT, TEAR_AT } from "./character";

const IDLE_FPS = 24;
const SPEAKING_FPS = 60;

/**
 * Yume drawn as layered SVG and animated by updating a handful of transforms
 * and one path per frame. No WebGL: it costs almost nothing on integrated
 * graphics, and the frame rate drops when she is idle or hidden.
 */
export class SvgAvatar implements AvatarAdapter {
  private readonly svg: SVGSVGElement;
  private readonly el: Record<string, SVGElement>;
  private readonly expr = new ExpressionBlender();
  private mouthOpen = 0;
  private mouthForm = 0.3;
  private targetLook = { x: 0, y: 0 };
  private look = { x: 0, y: 0 };
  private lastCursorAt = 0;
  private speaking = false;
  private fps = IDLE_FPS;
  private raf = 0;
  private lastFrame = 0;
  private start = performance.now();
  private nextBlinkAt = performance.now() + 2500;
  private blinkStart = -1;
  private paused = false;
  /** 0 = hands resting together, 1 = her hand raised in a talking gesture (smoothed). */
  private armLift = 0;
  private readonly written = new Map<string, string>();
  /** Resting posture now, easing toward moodTarget. */
  private mood: Mood = ASMR_MOOD;
  private moodTarget: Mood = ASMR_MOOD;

  constructor(private readonly container: HTMLElement) {
    container.innerHTML = CHARACTER_SVG;
    this.svg = container.querySelector("svg")!;
    const ids = [
      "root", "body", "hairBack", "head", "sideLocks", "mouth", "blushL", "blushR",
      "eyeOpenL", "eyeOpenR", "eyeClosedL", "eyeClosedR", "irisL", "irisR", "browL", "browR",
      "lidL", "lidR", "lowLidL", "lowLidR", "lowLashL", "lowLashR",
      "ponytail", "armL", "armR", "forearmL", "forearmR", "handL", "handR", "lashL", "lashR", "lidShadowL", "lidShadowR",
      "fxTear", "fxTearDrop", "fxSweat", "fxSweatDrop", "fxAnger", "fxAngerMark", "fxSparkle",
      ...SPARKLES_AT.map((_, i) => `fxSpark${i}`),
    ];
    this.el = Object.fromEntries(ids.map((id) => [id, this.svg.getElementById(id) as SVGElement]));
    this.raf = requestAnimationFrame(this.frame);
  }

  setMouth(open: number, form?: number): void {
    this.mouthOpen = open;
    if (form !== undefined) this.mouthForm = form;
  }

  setExpression(name: string): void {
    if (isExpression(name)) this.expr.set(name, performance.now());
  }

  /** Her lasting mood: sets the resting posture and the face she relaxes back to. */
  setMood(name: MoodName, intensity: number): void {
    this.moodTarget = moodPose(name, intensity);
    const w = restingWeights(intensity);
    this.expr.setResting(MOOD_FACE[name], w.face, performance.now(), w.effects);
  }

  relaxExpression(): void {
    this.expr.relax(performance.now());
  }

  lookAt(x: number, y: number): void {
    const r = this.svg.getBoundingClientRect();
    const s = this.scale(r);
    const fx = r.left + (FACE_CENTER.x - s.offX) * s.k;
    const fy = r.top + (FACE_CENTER.y - s.offY) * s.k;
    // Gentle saturation: looking across the whole screen still reads as "over there".
    this.targetLook = {
      x: Math.tanh((x - fx) / (window.innerWidth * 1.2)),
      y: Math.tanh(-(y - fy) / (window.innerHeight * 1.2)),
    };
    this.lastCursorAt = performance.now();
  }

  setSpeaking(speaking: boolean): void {
    this.speaking = speaking;
    this.fps = speaking ? SPEAKING_FPS : IDLE_FPS;
  }

  hitRect(): Rect | null {
    const r = this.svg.getBoundingClientRect();
    if (!r.width) return null;
    const s = this.scale(r);
    const b = CHARACTER_BOUNDS;
    return {
      x: r.left + (b.x - s.offX) * s.k,
      y: r.top + (b.y - s.offY) * s.k,
      width: b.width * s.k,
      height: b.height * s.k,
    };
  }

  pause(): void {
    this.paused = true;
    cancelAnimationFrame(this.raf);
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.lastFrame = 0;
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.container.innerHTML = "";
  }

  /** viewBox -> CSS px mapping for preserveAspectRatio="xMidYMax meet". */
  private scale(r: DOMRect): { k: number; offX: number; offY: number } {
    const { x, y, width: w, height: h } = VIEWBOX;
    const k = Math.min(r.width / w, r.height / h);
    return { k, offX: x + (w - r.width / k) / 2, offY: y + h - r.height / k };
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    if (now - this.lastFrame < 1000 / this.fps - 2) return;
    const dt = this.lastFrame ? Math.min(0.1, (now - this.lastFrame) / 1000) : 1 / this.fps;
    this.lastFrame = now;

    // Idle gaze: drift softly back toward the viewer when the cursor is still.
    const target = now - this.lastCursorAt > 4000 ? { x: Math.sin(now / 5300) * 0.15, y: Math.sin(now / 7100) * 0.08 } : this.targetLook;
    const k = 1 - Math.exp(-dt * 6);
    this.look.x += (target.x - this.look.x) * k;
    this.look.y += (target.y - this.look.y) * k;

    // Moods change posture slowly (about 1.5 s), unlike expressions.
    this.mood = lerpMood(this.mood, this.moodTarget, 1 - Math.exp(-dt * 2));

    const timeSec = (now - this.start) / 1000;
    const pose = computePose({
      timeSec,
      blink: this.blink(now),
      lookX: this.look.x,
      lookY: this.look.y,
      mouthOpen: this.mouthOpen,
      mouthForm: this.mouthForm,
      expr: this.expr.sample(now),
      mood: this.mood,
      speaking: this.speaking,
    });

    const { x: px, y: py } = HEAD_PIVOT;
    this.set("head", "transform", `translate(${f(pose.headX)} ${f(pose.headY + pose.breathe * 0.8)}) rotate(${f(pose.headTilt)} ${px} ${py})`);
    this.set("hairBack", "transform", `translate(${f(pose.headX * 0.8)} ${f(pose.headY + pose.breathe * 0.8)}) rotate(${f(pose.hairLag)} ${px} ${py})`);
    // The curl lags behind the head and swings a little on its own.
    const swing = -pose.hairLag * 0.5 + Math.sin(timeSec * 1.3) * 1.2;
    this.set("ponytail", "transform", `rotate(${f(swing)} ${PONYTAIL_PIVOT.x} ${PONYTAIL_PIVOT.y})`);
    this.set("sideLocks", "transform", `rotate(${f(-pose.headTilt * 0.25)} 150 150)`);
    this.set("body", "transform", `translate(0 ${f(pose.breathe * 0.6)}) scale(1 ${f(1 + pose.breathe * 0.006, 4)})`);
    this.set("mouth", "d", pose.mouthPath);

    // Arms: hands rest together; while she talks one hand lifts now and then.
    this.armLift += (gestureTarget(timeSec, this.speaking) - this.armLift) * (1 - Math.exp(-dt * 2.5));
    const arms = armPose(timeSec, pose.breathe, this.armLift);
    for (const side of ["L", "R"] as const) {
      const a = arms[side];
      this.set(`arm${side}`, "transform", `rotate(${f(a.upper)} ${SHOULDER.x} ${SHOULDER.y})`);
      this.set(`forearm${side}`, "transform", `rotate(${f(a.fore)} ${ELBOW.x} ${ELBOW.y})`);
      this.set(`hand${side}`, "transform", `rotate(${f(a.hand)} ${WRIST.x} ${WRIST.y})`);
    }
    const blush = f(0.25 + pose.blush * 0.75, 3);
    this.set("blushL", "opacity", blush);
    this.set("blushR", "opacity", blush);

    const open = pose.eyeOpen > 0.12;
    const closedShape = pose.eyeSmile > 0.3 ? EYE_CLOSED_SMILE : EYE_CLOSED;
    const lid = eyeLid(pose.eyeOpen);
    const low = eyeLowLid(pose.lowerLid);
    // Wider than fully open (surprise) gently enlarges the eye instead.
    const wide = f(Math.min(1.15, Math.max(1, pose.eyeOpen)), 3);
    for (const side of ["L", "R"] as const) {
      // The right eye is mirrored, so horizontal gaze flips sign there.
      const ix = side === "L" ? pose.irisX : -pose.irisX;
      this.set(`eyeOpen${side}`, "visibility", open ? "visible" : "hidden");
      this.set(`eyeOpen${side}`, "transform", `scale(1 ${wide})`);
      this.set(`lid${side}`, "d", lid.lid);
      this.set(`lash${side}`, "d", lid.lash);
      this.set(`lidShadow${side}`, "d", lid.lash);
      this.set(`lowLid${side}`, "d", low.lid);
      this.set(`lowLash${side}`, "d", low.line);
      this.set(`eyeClosed${side}`, "visibility", open ? "hidden" : "visible");
      this.set(`eyeClosed${side}`, "d", closedShape);
      this.set(`iris${side}`, "transform", `translate(${f(ix)} ${f(pose.irisY)}) scale(${f(pose.irisScale, 3)})`);
      this.set(`brow${side}`, "transform", `translate(0 ${f(pose.browY)}) rotate(${f(pose.browAngle)})`);
    }
    this.effects(pose.effects, timeSec);
  };

  /** Tear, sweat drop, anger mark and sparkles: fade with their weights, with a little motion. */
  private effects(fx: { tear: number; sweat: number; anger: number; sparkle: number }, t: number): void {
    const show = (id: string, w: number) => {
      this.set(id, "visibility", w > 0.02 ? "visible" : "hidden");
      this.set(id, "opacity", f(Math.min(1, w), 2));
    };
    // The tear slides down the cheek, fading at the bottom, then starts again.
    const p = (t % 2.4) / 2.4;
    show("fxTear", fx.tear * (p < 0.8 ? 1 : (1 - p) / 0.2));
    if (fx.tear > 0.02) this.set("fxTearDrop", "transform", `translate(${TEAR_X} ${f(TEAR_Y + p * 16)})`);
    show("fxSweat", fx.sweat);
    if (fx.sweat > 0.02) this.set("fxSweatDrop", "transform", `translate(${SWEAT_X} ${f(SWEAT_Y + Math.sin(t * 2) * 1.2)}) rotate(-12)`);
    show("fxAnger", fx.anger);
    if (fx.anger > 0.02) this.set("fxAngerMark", "transform", `translate(${ANGER_X} ${ANGER_Y}) scale(${f(1 + Math.max(0, Math.sin(t * 6)) * 0.18, 3)})`);
    show("fxSparkle", fx.sparkle);
    if (fx.sparkle > 0.02) {
      SPARKLES_AT.forEach((s, i) => {
        const k = 0.6 + 0.4 * Math.abs(Math.sin(t * 3 + i * 1.7));
        this.set(`fxSpark${i}`, "transform", `translate(${s.x} ${s.y}) scale(${f(k, 3)}) rotate(${f(t * 20 + i * 30)})`);
      });
    }
  }

  /** 1 = open, dipping to 0 for ~150 ms every few seconds (less often when sleepy). */
  private blink(now: number): number {
    if (this.blinkStart < 0 && now >= this.nextBlinkAt) this.blinkStart = now;
    if (this.blinkStart < 0) return 1;
    const p = (now - this.blinkStart) / 160;
    if (p >= 1) {
      this.blinkStart = -1;
      const gap = 2500 + Math.random() * 4000 + this.mood.sleepy * 2000;
      // Occasionally a quick double blink.
      this.nextBlinkAt = now + (Math.random() < 0.15 ? 220 : gap);
      return 1;
    }
    return Math.abs(1 - 2 * p);
  }

  /** Only touch the DOM when a value actually changed. */
  private set(id: string, attr: string, value: string): void {
    const key = `${id}|${attr}`;
    if (this.written.get(key) === value) return;
    this.el[id]?.setAttribute(attr, value);
    this.written.set(key, value);
  }
}

function f(v: number, digits = 2): string {
  return v.toFixed(digits);
}

const { x: TEAR_X, y: TEAR_Y } = TEAR_AT;
const { x: SWEAT_X, y: SWEAT_Y } = SWEAT_AT;
const { x: ANGER_X, y: ANGER_Y } = ANGER_AT;
