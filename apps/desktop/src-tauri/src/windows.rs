use tauri::{AppHandle, Manager, PhysicalPosition};

pub const OVERLAY: &str = "overlay";
pub const CHAT: &str = "chat";

/// Puts the avatar in the bottom-right corner of the primary monitor's work area.
pub fn place_overlay(app: &AppHandle) {
    let Some(win) = app.get_webview_window(OVERLAY) else { return };
    let (Ok(Some(monitor)), Ok(size)) = (win.primary_monitor(), win.outer_size()) else { return };
    let area = monitor.work_area();
    let margin = (24.0 * monitor.scale_factor()) as i32;
    let x = area.position.x + area.size.width as i32 - size.width as i32 - margin;
    let y = area.position.y + area.size.height as i32 - size.height as i32;
    let _ = win.set_position(PhysicalPosition::new(x, y));
}

pub fn toggle_overlay(app: &AppHandle) -> bool {
    let Some(win) = app.get_webview_window(OVERLAY) else { return false };
    let visible = win.is_visible().unwrap_or(true);
    let _ = if visible { win.hide() } else { win.show() };
    !visible
}

#[tauri::command]
pub fn open_chat(app: AppHandle) {
    show_chat(&app);
}

pub fn show_chat(app: &AppHandle) {
    if let Some(win) = app.get_webview_window(CHAT) {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}
