use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, Wry,
};

use crate::windows;

/// Event the overlay window listens to; payload is the new muted state.
pub const EVENT_MUTE: &str = "tray:mute";
/// Payload: whether hands-free listening is on.
pub const EVENT_HANDSFREE: &str = "tray:handsfree";

/// The disabled tray line that shows the current push-to-talk hotkey.
pub struct PttHint(pub MenuItem<Wry>);

pub fn set_ptt_hint(app: &AppHandle, hotkey: &str) {
    if let Some(hint) = app.try_state::<PttHint>() {
        let _ = hint.0.set_text(format!("Hold {hotkey} to talk"));
    }
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let toggle_avatar = MenuItem::with_id(app, "toggle_avatar", "Hide avatar", true, None::<&str>)?;
    let open_chat = MenuItem::with_id(app, "open_chat", "Open chat", true, None::<&str>)?;
    let mute = CheckMenuItem::with_id(app, "mute", "Mute voice", true, false, None::<&str>)?;
    let handsfree = CheckMenuItem::with_id(app, "handsfree", "Hands-free listening", true, false, None::<&str>)?;
    let ptt_hint = MenuItem::with_id(app, "ptt_hint", "Hold Ctrl+Shift+Space to talk", false, None::<&str>)?;
    app.manage(PttHint(ptt_hint.clone()));
    let quit = MenuItem::with_id(app, "quit", "Quit Yume", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[&open_chat, &toggle_avatar, &mute, &PredefinedMenuItem::separator(app)?, &ptt_hint, &handsfree, &PredefinedMenuItem::separator(app)?, &quit],
    )?;

    let toggle_item = toggle_avatar.clone();
    let mute_item = mute.clone();
    let handsfree_item = handsfree.clone();

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Yume")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "open_chat" => windows::show_chat(app),
            "toggle_avatar" => {
                let now_visible = windows::toggle_overlay(app);
                let _ = toggle_item.set_text(if now_visible { "Hide avatar" } else { "Show avatar" });
            }
            "mute" => {
                let muted = mute_item.is_checked().unwrap_or(false);
                let _ = app.emit(EVENT_MUTE, muted);
            }
            "handsfree" => {
                let on = handsfree_item.is_checked().unwrap_or(false);
                let _ = app.emit(EVENT_HANDSFREE, on);
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                windows::show_chat(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}
