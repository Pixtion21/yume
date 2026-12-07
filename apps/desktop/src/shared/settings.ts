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

/** Yume's hosted server, built into release builds. */
export const HOSTED_PROXY_URL = "wss://yume-proxy.onrender.com/v1/session";

/**
 * Release builds use the hosted server; dev builds use a local proxy (the hosted
 * one only accepts the installed app). A build can override both with
 * VITE_PROXY_URL, and users can set their own server in Settings (docs/DEPLOY.md).
 */
export const DEFAULT_PROXY_URL: string =
  import.meta.env?.VITE_PROXY_URL ?? (import.meta.env?.DEV ? "ws://localhost:8787/v1/session" : HOSTED_PROXY_URL);

/**
 * Client token for the hosted server, built into release builds from VITE_CLIENT_TOKEN
 * (apps/desktop/.env.production.local, never committed). Not a secret once shipped:
 * anyone with the installer can extract it, so it gets its own entry in the server's
 * DEV_CLIENT_TOKENS and can be revoked on its own.
 */
export const BUILT_IN_CLIENT_TOKEN: string | null =
  (import.meta.env?.VITE_CLIENT_TOKEN as string | undefined)?.trim() || null;

/**
 * Token to present to `proxyUrl`: one the user saved wins; otherwise the built-in
 * token, but only for the hosted server it was made for.
 */
export function pickClientToken(
  saved: string | null,
  proxyUrl: string,
  builtIn: string | null = BUILT_IN_CLIENT_TOKEN,
): string | null {
  if (saved) return saved;
  return proxyUrl === HOSTED_PROXY_URL ? builtIn : null;
}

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
    proxyUrl: normalizeProxyUrl(s.proxyUrl) ?? DEFAULTS.proxyUrl, // empty = the built-in server
    volume: Math.min(1, Math.max(0, Number(s.volume) || 0)),
    sensitivity: s.sensitivity in SENSITIVITY_RATIO ? s.sensitivity : DEFAULTS.sensitivity,
    hotkey: (HOTKEYS as readonly string[]).includes(s.hotkey) ? s.hotkey : DEFAULTS.hotkey,
    theme: s.theme === "light" || s.theme === "dark" ? s.theme : "system",
  };
}
