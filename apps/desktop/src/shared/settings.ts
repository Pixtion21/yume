/**
 * User settings, shared by both windows (same origin, so the same localStorage).
 * The chat window edits them; the overlay applies them when "settings:changed" fires.
 */
export type Sensitivity = "low" | "medium" | "high";
export type Theme = "system" | "light" | "dark";

export interface Settings {
  /** WebSocket URL of the proxy, e.g. wss://yume-proxy.onrender.com/v1/session */
  proxyUrl: string;
  /** Voice volume 0..1 */
  volume: number;
  /** How easily hands-free mode decides you're talking. */
  sensitivity: Sensitivity;
  /** Push-to-talk hotkey (Tauri accelerator syntax). */
  hotkey: string;
  /** Chat window colours; "system" follows Windows' app mode. */
  theme: Theme;
}

export const HOTKEYS = ["Ctrl+Shift+Space", "Ctrl+Alt+Space", "Ctrl+Shift+Y", "F8", "F9"] as const;

/**
 * Dev builds talk to a local proxy. Release builds ship with no server: each
 * user points the app at their own (see docs/DEPLOY.md), unless the build sets VITE_PROXY_URL.
 */
export const DEFAULT_PROXY_URL: string =
  import.meta.env?.VITE_PROXY_URL ?? (import.meta.env?.DEV ? "ws://localhost:8787/v1/session" : "");

export const DEFAULTS: Settings = {
  proxyUrl: DEFAULT_PROXY_URL,
  volume: 1,
  sensitivity: "medium",
  hotkey: "Ctrl+Shift+Space",
  theme: "system",
};

/** VAD loudness ratio over the noise floor for each sensitivity. */
export const SENSITIVITY_RATIO: Record<Sensitivity, number> = { low: 4.5, medium: 3, high: 2 };

const KEY = "yume.settings";

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    return normalize({ ...DEFAULTS, ...raw });
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings): Settings {
  const clean = normalize(s);
  localStorage.setItem(KEY, JSON.stringify(clean));
  return clean;
}

/** Accepts ws:// and wss:// only; a bare host becomes wss://host/v1/session. */
export function normalizeProxyUrl(input: string): string | null {
  let v = input.trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) v = v.replace(/^http/i, "ws");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) && !/^wss?:\/\//i.test(v)) return null; // other schemes
  if (!/^wss?:\/\//i.test(v)) v = `wss://${v}`;
  try {
    const u = new URL(v);
    if (u.protocol !== "ws:" && u.protocol !== "wss:") return null;
    if (u.pathname === "/" || u.pathname === "") u.pathname = "/v1/session";
    return u.toString();
  } catch {
    return null;
  }
}

function normalize(s: Settings): Settings {
  return {
    proxyUrl: normalizeProxyUrl(s.proxyUrl) ?? DEFAULTS.proxyUrl, // "" = not set up yet
    volume: Math.min(1, Math.max(0, Number(s.volume) || 0)),
    sensitivity: s.sensitivity in SENSITIVITY_RATIO ? s.sensitivity : DEFAULTS.sensitivity,
    hotkey: (HOTKEYS as readonly string[]).includes(s.hotkey) ? s.hotkey : DEFAULTS.hotkey,
    theme: s.theme === "light" || s.theme === "dark" ? s.theme : "system",
  };
}
