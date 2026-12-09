//! Client token for the proxy. On Windows it lives in Credential Manager, never in
//! localStorage or files. On Android it lives in the app's private data folder,
//! which other apps can't read (Android has no Credential Manager equivalent
//! reachable from Rust without a Kotlin plugin).

fn check(token: &str) -> Result<&str, String> {
    let token = token.trim();
    if token.len() < 16 || token.len() > 1024 {
        return Err("Token must be between 16 and 1024 characters.".into());
    }
    Ok(token)
}

#[cfg(desktop)]
mod imp {
    const SERVICE: &str = "dev.whisper.yume";
    const ACCOUNT: &str = "proxy-client-token";

    fn entry() -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, ACCOUNT).map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub fn get_client_token() -> Result<Option<String>, String> {
        match entry()?.get_password() {
            Ok(t) => Ok(Some(t)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    #[tauri::command]
    pub fn set_client_token(token: String) -> Result<(), String> {
        entry()?.set_password(super::check(&token)?).map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub fn clear_client_token() -> Result<(), String> {
        match entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[cfg(mobile)]
mod imp {
    use std::path::PathBuf;
    use tauri::{AppHandle, Manager};

    fn path(app: &AppHandle) -> Result<PathBuf, String> {
        let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
        Ok(dir.join("proxy-client-token"))
    }

    #[tauri::command]
    pub fn get_client_token(app: AppHandle) -> Result<Option<String>, String> {
        match std::fs::read_to_string(path(&app)?) {
            Ok(t) if !t.trim().is_empty() => Ok(Some(t.trim().to_string())),
            Ok(_) => Ok(None),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }

    #[tauri::command]
    pub fn set_client_token(app: AppHandle, token: String) -> Result<(), String> {
        let token = super::check(&token)?;
        let p = path(&app)?;
        if let Some(dir) = p.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(p, token).map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub fn clear_client_token(app: AppHandle) -> Result<(), String> {
        match std::fs::remove_file(path(&app)?) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

pub use imp::*;
