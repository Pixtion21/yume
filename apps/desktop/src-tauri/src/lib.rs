mod autostart;
mod cursor;
mod hotkey;
mod secure_store;
mod tray;
mod windows;

use tauri::WindowEvent;

pub fn run() {
    tauri::Builder::default()
        .plugin(hotkey::plugin())
        .plugin(autostart::plugin())
        .manage(cursor::HitState::default())
        .invoke_handler(tauri::generate_handler![
            secure_store::get_client_token,
            secure_store::set_client_token,
            secure_store::clear_client_token,
            windows::open_chat,
            cursor::set_hit_region,
            hotkey::set_ptt_hotkey,
            autostart::get_autostart,
            autostart::set_autostart,
        ])
        .setup(|app| {
            windows::place_overlay(app.handle());
            tray::create(app.handle())?;
            cursor::start(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the chat only hides it; the app lives on in the tray.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == windows::CHAT {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Yume");
}
