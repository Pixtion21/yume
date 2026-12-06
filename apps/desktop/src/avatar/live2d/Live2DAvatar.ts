import "@pixi/unsafe-eval"; // lets Pixi compile shaders without eval(), so the strict CSP can stay
import { Application, Ticker } from "pixi.js";
import { Live2DModel } from "pixi-live2d-display-lipsyncpatch/cubism4";
import type { AvatarAdapter, Rect } from "../AvatarAdapter";
import { ExpressionBlender, isExpression } from "../expressions";

const IDLE_FPS = 30;
const SPEAKING_FPS = 60;

interface CoreModel {
  setParameterValueById(id: string, value: number, weight?: number): void;
  getParameterValueById(id: string): number;
  getParameterIndex(id: string): number;
}

/**
 * A resting "ASMR" mood layered on top of whatever motion is playing:
 * heavy-lidded eyes, a head tilted toward the listener, a faint blush,
 * and slower breathing. All values are blended in, never hard-set.
 */
export interface Mood {
  /** 0 = wide awake, 1 = eyes nearly shut. Blinks still happen on top. */
  sleepy: number;
  /** Head tilt in degrees (ParamAngleZ); positive leans toward the screen's right. */
  tilt: number;
  /** Body lean in degrees (ParamBodyAngleX), as if leaning in to whisper. */
  lean: number;
  /** 0..1 blush (ParamTere / ParamCheek). */
  blush: number;
  /** Multiplier on idle motion speed (1 = normal). */
  idleSpeed: number;
}

export const ASMR_MOOD: Mood = { sleepy: 0.38, tilt: 7, lean: 3, blush: 0.35, idleSpeed: 0.6 };

export interface Live2DAvatarOptions {
  modelUrl: string;
  /** Fraction of the window height the model's full height should take. */
  heightFraction?: number;
  /** Where the face sits, as a fraction of model height from its top (for eye tracking). */
  faceY?: number;
  /** Fraction of the model's height (from its top) that sits on the window's bottom edge; <1 crops to the upper body. */
  cropY?: number;
  mood?: Mood;
}

/**
 * Live2D (Cubism 4/5) avatar drawn with Pixi on a transparent canvas.
 * Mouth parameters are written in `beforeModelUpdate`, after motions and
 * physics, so idle motions can't overwrite the lip-sync.
 */
export class Live2DAvatar implements AvatarAdapter {
  private mouthOpen = 0;
  private mouthForm = 0.35; // a gentle resting smile
  private paused = false;
  private speaking = false;
  private readonly expr = new ExpressionBlender();

  private constructor(
    private readonly app: Application,
    private readonly model: Live2DModel,
    private readonly opts: Required<Live2DAvatarOptions>,
  ) {
    (model.internalModel as unknown as { on(ev: string, fn: () => void): void }).on("beforeModelUpdate", () => {
      const core = model.internalModel.coreModel as CoreModel;
      core.setParameterValueById("ParamMouthOpenY", this.mouthOpen);
      const blend = this.expr.sample(performance.now());
      core.setParameterValueById("ParamMouthForm", clamp(this.mouthForm + blend.mouthForm * 0.7, -1, 1));
      this.applyMood(core);
      for (const [id, v] of Object.entries(blend.add)) this.add(core, id, v);
      for (const [id, k] of Object.entries(blend.mul)) {
        if (k !== 1 && core.getParameterIndex(id) >= 0) core.setParameterValueById(id, core.getParameterValueById(id) * k);
      }
    });
    window.addEventListener("resize", this.layout);
    this.layout();
    const speed = opts.mood.idleSpeed;
    if (speed !== 1) {
      const mm = model.internalModel.motionManager as unknown as { update(core: unknown, now: number): boolean };
      const orig = mm.update.bind(mm);
      let virt = 0;
      let last = -1;
      // Motions advance on a slowed virtual clock; physics, blinks and lip-sync stay real-time.
      mm.update = (core, now) => {
        if (last >= 0) virt += (now - last) * (this.speaking ? 1 : speed);
        last = now;
        return orig(core, virt);
      };
    }
    Ticker.shared.maxFPS = IDLE_FPS;
  }

  static async create(canvas: HTMLCanvasElement, options: Live2DAvatarOptions): Promise<Live2DAvatar> {
    if (!("Live2DCubismCore" in window)) {
      throw new Error("Live2D Cubism Core is not loaded (public/live2d/live2dcubismcore.min.js).");
    }
    const app = new Application({
      view: canvas,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
      resizeTo: window,
    });
    const model = await Live2DModel.from(options.modelUrl, {
      ticker: Ticker.shared,
      autoHitTest: false,
      autoFocus: false, // we drive focus from the global cursor position instead
    });
    app.stage.addChild(model);
    return new Live2DAvatar(app, model, {
      heightFraction: 0.98,
      faceY: 0.2,
      cropY: 1,
      mood: { sleepy: 0, tilt: 0, lean: 0, blush: 0, idleSpeed: 1 },
      ...options,
    });
  }

  setMouth(open: number, form?: number): void {
    this.mouthOpen = clamp(open, 0, 1);
    if (form !== undefined) this.mouthForm = clamp(form, -1, 1);
  }

  setExpression(name: string): void {
    if (isExpression(name)) this.expr.set(name, performance.now());
  }

  relaxExpression(): void {
    this.expr.relax(performance.now());
  }

  lookAt(x: number, y: number): void {
    const b = this.model.getBounds();
    const faceX = b.x + b.width / 2;
    const faceY = b.y + b.height * this.opts.faceY;
    // Normalise so that looking across the screen saturates gently rather than snapping.
    const nx = clamp((x - faceX) / (window.innerWidth * 1.5), -1, 1);
    const ny = clamp(-(y - faceY) / (window.innerHeight * 1.2), -1, 1);
    this.model.internalModel.focusController.focus(nx, ny);
  }

  setSpeaking(speaking: boolean): void {
    this.speaking = speaking;
    Ticker.shared.maxFPS = speaking ? SPEAKING_FPS : IDLE_FPS;
  }

  hitRect(): Rect | null {
    const b = this.model.getBounds();
    if (!b.width || !b.height) return null;
    // Live2D canvases include empty margins; trim the sides so clicks near her still pass through.
    const insetX = b.width * 0.22;
    const insetTop = b.height * 0.04;
    return { x: b.x + insetX, y: b.y + insetTop, width: b.width - insetX * 2, height: b.height - insetTop };
  }

  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.app.ticker.stop();
    Ticker.shared.stop();
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    Ticker.shared.start();
    this.app.ticker.start();
  }

  destroy(): void {
    window.removeEventListener("resize", this.layout);
    this.app.destroy(false, { children: true });
  }

  private applyMood(core: CoreModel): void {
    const mood = this.opts.mood;
    // Heavy lids: scale whatever the blink/motion set, so blinks still read.
    const lid = 1 - mood.sleepy;
    for (const id of ["ParamEyeLOpen", "ParamEyeROpen"]) {
      core.setParameterValueById(id, core.getParameterValueById(id) * lid);
    }
    this.add(core, "ParamAngleZ", mood.tilt);
    this.add(core, "ParamBodyAngleX", mood.lean);
    for (const id of ["ParamTere", "ParamCheek"]) {
      if (core.getParameterIndex(id) >= 0) {
        core.setParameterValueById(id, Math.max(core.getParameterValueById(id), mood.blush));
      }
    }
  }

  private add(core: CoreModel, id: string, delta: number): void {
    if (delta && core.getParameterIndex(id) >= 0) {
      core.setParameterValueById(id, core.getParameterValueById(id) + delta);
    }
  }

  private layout = (): void => {
    const m = this.model;
    const scale = (window.innerHeight * this.opts.heightFraction) / (m.internalModel.originalHeight * this.opts.cropY);
    m.scale.set(scale);
    m.anchor.set(0.5, this.opts.cropY);
    m.position.set(window.innerWidth / 2, window.innerHeight);
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
