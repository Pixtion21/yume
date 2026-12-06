/** Rectangle in CSS pixels, relative to the overlay window's top-left corner. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * What the rest of the app needs from an avatar renderer. Live2D implements it
 * today; a VRM (3D) renderer can implement the same surface later.
 */
export interface AvatarAdapter {
  /** open: 0 (closed) .. 1 (wide); form: -1 (pout/round) .. 1 (smile/wide). */
  setMouth(open: number, form?: number): void;
  /** Blend to a named facial expression (unknown names are ignored). */
  setExpression(name: string): void;
  /** Ease back to the resting face. */
  relaxExpression(): void;
  /** Point to look at, in CSS px relative to the overlay window (may be outside it). */
  lookAt(x: number, y: number): void;
  /** Speaking raises the frame rate for smooth lip-sync; idle runs slower to save power. */
  setSpeaking(speaking: boolean): void;
  /** Area that should catch mouse clicks; everything else in the window clicks through. */
  hitRect(): Rect | null;
  pause(): void;
  resume(): void;
  destroy(): void;
}
