import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Theme } from "./settings";

const media = typeof matchMedia === "function" ? matchMedia("(prefers-color-scheme: dark)") : null;
let current: Theme = "system";

/** Applies the theme to this window: page colours via data-theme, title bar via Tauri. */
export function applyTheme(theme: Theme): void {
  current = theme;
  const dark = theme === "dark" || (theme === "system" && !!media?.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  // null = follow Windows; the title bar then matches the system setting.
  try {
    void getCurrentWindow()
      .setTheme(theme === "system" ? null : theme)
      .catch(() => {});
  } catch {
    /* not running inside Tauri (e.g. a plain browser preview) */
  }
}

// Follow Windows switching between light and dark while "system" is selected.
media?.addEventListener("change", () => {
  if (current === "system") applyTheme("system");
});
