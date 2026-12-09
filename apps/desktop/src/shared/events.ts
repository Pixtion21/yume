/**
 * Events between the two windows (Tauri global events).
 *
 * The overlay window owns the proxy connection and the audio, because that is
 * where the avatar lives and lip-sync must share the audio clock. The chat
 * window is UI only: it asks the overlay to send, and renders what it reports.
 */
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { TurnEndReason, TurnTimings } from "@whisper/protocol";
import type { Settings } from "./settings";
import type { MoodName } from "./mood";

export type ConnectionState = "connecting" | "ready" | "offline" | "needs-token";

export interface ChatLine {
  turnId: number;
  role: "user" | "assistant";
  text: string;
  /** user lines: still being spoken / transcribed; assistant lines: streaming / how the turn ended */
  status?: "listening" | "transcribing" | "streaming" | TurnEndReason;
  timings?: TurnTimings;
  /** ms from pressing send to the first audible sample, measured in the app */
  ttfaMs?: number;
}

export interface AppEvents {
  // chat -> overlay
  "chat:send": { text: string };
  "chat:stop": null;
  "chat:sync": null;
  "chat:token-changed": null;
  // overlay -> chat
  "session:status": { state: ConnectionState; detail?: string };
  "session:transcript": { lines: ChatLine[] };
  "session:line": ChatLine;
  /** Microphone is capturing a voice message (push-to-talk held, or hands-free heard speech). */
  "session:listening": { listening: boolean; handsFree: boolean };
  "session:speaking": { speaking: boolean };
  /** Yume's lasting mood changed (or faded). intensity 0..1; 0 when calm. */
  "session:mood": { name: MoodName; intensity: number };
  // tray (Rust) -> overlay
  "tray:mute": boolean;
  "tray:handsfree": boolean;
  /** Push-to-talk hotkey pressed (true) / released (false). */
  "ptt": boolean;
  // chat -> overlay (mic button)
  "chat:ptt": boolean;
  "settings:changed": Settings;
}

export function send<K extends keyof AppEvents>(name: K, payload: AppEvents[K]): Promise<void> {
  return emit(name, payload);
}

export function on<K extends keyof AppEvents>(name: K, fn: (payload: AppEvents[K]) => void): Promise<UnlistenFn> {
  return listen<AppEvents[K]>(name, (e) => fn(e.payload));
}
