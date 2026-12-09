import type { MoodInput, MoodName } from "@whisper/protocol";
import type { ElevenLabsConfig } from "./elevenlabs";

type VoiceSettings = ElevenLabsConfig["voiceSettings"];

interface MoodVoice {
  /** Added to stability (lower = more expressive, higher = steadier). */
  stability: number;
  /** Added to style exaggeration (some models, e.g. Flash, may ignore it). */
  style: number;
  /** Multiplies speed. */
  speed: number;
}

/** How each mood nudges her voice, at full intensity. Calm is the configured voice. */
export const MOOD_VOICE: Record<MoodName, MoodVoice> = {
  calm: { stability: 0, style: 0, speed: 1 },
  happy: { stability: -0.12, style: 0.15, speed: 1.05 },
  excited: { stability: -0.2, style: 0.25, speed: 1.09 },
  sad: { stability: 0.05, style: 0.1, speed: 0.94 },
  sleepy: { stability: 0.1, style: 0, speed: 0.93 },
  shy: { stability: -0.05, style: 0.05, speed: 0.97 },
  worried: { stability: -0.12, style: 0.1, speed: 1.03 },
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

/** The configured voice settings, shifted toward her mood by its intensity. */
export function voiceSettingsFor(base: VoiceSettings, mood: MoodInput | undefined): VoiceSettings {
  if (!mood || mood.name === "calm") return base;
  const m = MOOD_VOICE[mood.name];
  const k = clamp(mood.intensity, 0, 1);
  return {
    ...base,
    stability: round(clamp(base.stability + m.stability * k, 0, 1)),
    style: round(clamp(base.style + m.style * k, 0, 1)),
    // ElevenLabs accepts 0.7..1.2.
    speed: round(clamp((base.speed ?? 1) * (1 + (m.speed - 1) * k), 0.7, 1.2)),
  };
}
