/** True inside the Android (or iOS) app: one screen, no tray, no global hotkeys. */
export const MOBILE: boolean =
  typeof navigator !== "undefined" && /Android|iPhone|iPad/i.test(navigator.userAgent);
