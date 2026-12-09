/**
 * Yume's lasting mood: set by <mood:NAME> tags in her replies, fading back to
 * calm on its own. Pure functions with an injected clock, plus localStorage
 * persistence so a restart picks up where she was (minus the time that passed).
 */
import { isMood, MOODS, type MoodInput, type MoodName } from "@whisper/protocol";

export { isMood, MOODS, type MoodName };

export interface MoodState {
  name: MoodName;
  /** 1 when just set, halving every HALF_LIFE_MS. */
  intensity: number;
  /** Clock time (ms since epoch) at which `intensity` was measured. */
  at: number;
}

/** Intensity halves this often, so a strong mood lasts about 20 minutes. */
export const HALF_LIFE_MS = 10 * 60_000;
/** Below this she has settled back to calm. */
export const SETTLE_BELOW = 0.25;

export const CALM: MoodState = { name: "calm", intensity: 0, at: 0 };

export function setMood(name: MoodName, now: number): MoodState {
  return name === "calm" ? { ...CALM, at: now } : { name, intensity: 1, at: now };
}

/** The mood as of `now`: faded by the time since it was measured. */
export function decay(s: MoodState, now: number): MoodState {
  if (s.name === "calm") return { ...CALM, at: now };
  const elapsed = Math.max(0, now - s.at);
  const intensity = s.intensity * Math.pow(0.5, elapsed / HALF_LIFE_MS);
  if (intensity < SETTLE_BELOW) return { ...CALM, at: now };
  return { name: s.name, intensity, at: now };
}

/** What travels with a turn (rounded so it's tidy on the wire). */
export function moodInput(s: MoodState): MoodInput {
  return { name: s.name, intensity: Math.round(s.intensity * 100) / 100 };
}

export const MOOD_LABEL: Record<MoodName, string> = {
  calm: "Calm",
  happy: "Happy",
  excited: "Excited",
  sad: "Sad",
  sleepy: "Sleepy",
  shy: "Shy",
  worried: "Worried",
};

const KEY = "yume.mood";

export function loadMood(now: number, storage: Pick<Storage, "getItem"> | undefined = globalThis.localStorage): MoodState {
  try {
    const raw = JSON.parse(storage?.getItem(KEY) ?? "null") as Partial<MoodState> | null;
    if (!raw || typeof raw.name !== "string" || !isMood(raw.name)) return { ...CALM, at: now };
    const intensity = Number(raw.intensity);
    const at = Number(raw.at);
    if (!Number.isFinite(intensity) || !Number.isFinite(at)) return { ...CALM, at: now };
    // A clock that moved backwards shouldn't make her mood stronger.
    return decay({ name: raw.name, intensity: Math.min(1, Math.max(0, intensity)), at: Math.min(at, now) }, now);
  } catch {
    return { ...CALM, at: now };
  }
}

export function saveMood(s: MoodState, storage: Pick<Storage, "setItem"> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full or unavailable: the mood just won't survive a restart */
  }
}
