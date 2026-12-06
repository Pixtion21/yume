//! Global cursor polling for the avatar overlay.
//!
//! A transparent window would normally swallow every click on its rectangle.
//! Instead we poll the cursor (~30 Hz), let clicks through everywhere except
//! the avatar's own hit region, and send the cursor position to the page so
//! her eyes can follow it even when it is outside the window.

use std::sync::Mutex;
use std::thread;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::windows::OVERLAY;

/// Hit region in CSS px relative to the overlay window.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
pub struct HitRegion {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Default)]
pub struct HitState(pub Mutex<Option<HitRegion>>);

#[derive(Clone, Serialize)]
struct CursorPayload {
    /// CSS px relative to the overlay window's top-left (can be negative/outside).
    x: f64,
    y: f64,
    inside: bool,
}

#[tauri::command]
pub fn set_hit_region(state: State<HitState>, region: Option<HitRegion>) {
    *state.0.lock().unwrap() = region;
}

pub fn start(app: &AppHandle) {
    let app = app.clone();
    thread::spawn(move || {
        let mut ignoring: Option<bool> = None;
        let mut last: (f64, f64) = (f64::NAN, f64::NAN);
        loop {
            thread::sleep(Duration::from_millis(33));
            let Some(win) = app.get_webview_window(OVERLAY) else { continue };
            if !win.is_visible().unwrap_or(false) {
                continue;
            }
            let (Ok(cursor), Ok(pos), Ok(scale)) = (win.cursor_position(), win.inner_position(), win.scale_factor())
            else {
                continue;
            };
            let x = (cursor.x - pos.x as f64) / scale;
            let y = (cursor.y - pos.y as f64) / scale;

            let region = *app.state::<HitState>().0.lock().unwrap();
            let inside = match region {
                // Until the page reports a region, keep the whole window clickable.
                None => true,
                Some(r) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height,
            };
            if ignoring != Some(!inside) {
                if win.set_ignore_cursor_events(!inside).is_ok() {
                    ignoring = Some(!inside);
                }
            }
            if (x - last.0).abs() > 0.5 || (y - last.1).abs() > 0.5 {
                last = (x, y);
                let _ = win.emit_to(OVERLAY, "cursor:move", CursorPayload { x, y, inside });
            }
        }
    });
}
