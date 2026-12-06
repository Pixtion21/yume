//! Client token for the proxy, kept in Windows Credential Manager, never in
//! localStorage or files. M5 replaces this with a rotating refresh token.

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
    let token = token.trim();
    if token.len() < 16 || token.len() > 1024 {
        return Err("Token must be between 16 and 1024 characters.".into());
    }
    entry()?.set_password(token).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_client_token() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}
