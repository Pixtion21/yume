//! Push-to-talk: hold a global hotkey (default Ctrl+Shift+Space) anywhere in Windows.

use std::str::FromStr;

use tauri::{AppHandle, Emitter, Runtime};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

/// Event the overlay listens to; payload: true on press, false on release.
pub const EVENT_PTT: &str = "ptt";
pub const DEFAULT_HOTKEY: &str = "Ctrl+Shift+Space";

pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_shortcuts([DEFAULT_HOTKEY])
        .expect("valid push-to-talk shortcut")
        // Only one shortcut is ever registered, so any event is push-to-talk.
        .with_handler(|app, _shortcut, event| {
            let _ = app.emit(EVENT_PTT, event.state() == ShortcutState::Pressed);
        })
        .build()
}

/// Swap the push-to-talk hotkey. On failure (taken by another app) the old one stays.
#[tauri::command]
pub fn set_ptt_hotkey(app: AppHandle, hotkey: String) -> Result<(), String> {
    let new = Shortcut::from_str(&hotkey).map_err(|e| format!("Invalid hotkey: {e}"))?;
    let gs = app.global_shortcut();
    if gs.is_registered(new) {
        return Ok(());
    }
    let _ = gs.unregister_all();
    if let Err(e) = gs.register(new) {
        let _ = gs.register(Shortcut::from_str(DEFAULT_HOTKEY).expect("default hotkey"));
        return Err(format!("Couldn't use {hotkey} (another app may own it): {e}"));
    }
    crate::tray::set_ptt_hint(&app, &hotkey);
    Ok(())
}
