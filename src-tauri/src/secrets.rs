//! API keys in the macOS Keychain (service "dev.gokberk.kite"), never on disk in plain text.

use std::collections::HashMap;
use std::sync::Mutex;

const SERVICE: &str = "dev.gokberk.kite";
const ALLOWED: &[&str] = &["openrouter"];

/// Keys read since Kite started: macOS may ask for a password at every Keychain read, so each
/// key is read once. The lock is held while reading, so windows that ask together share one question.
static READ: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

/// The key from memory, or from `read` the first time. A missing key or a refusal isn't kept.
fn once(
    kept: &Mutex<Option<HashMap<String, String>>>,
    name: &str,
    read: impl FnOnce() -> Result<Option<String>, String>,
) -> Result<Option<String>, String> {
    let mut kept = kept.lock().map_err(|e| e.to_string())?;
    let kept = kept.get_or_insert_with(HashMap::new);
    if let Some(v) = kept.get(name) {
        return Ok(Some(v.clone()));
    }
    let value = read()?;
    if let Some(v) = &value {
        kept.insert(name.to_string(), v.clone());
    }
    Ok(value)
}

fn entry(name: &str) -> Result<keyring::Entry, String> {
    if !ALLOWED.contains(&name) {
        return Err(format!("bilinmeyen anahtar: {name}"));
    }
    keyring::Entry::new(SERVICE, name).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn secret_get(name: String) -> Result<Option<String>, String> {
    let entry = entry(&name)?;
    once(&READ, &name, || match entry.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    })
}

#[tauri::command]
pub async fn secret_set(name: String, value: String) -> Result<(), String> {
    let e = entry(&name)?;
    // Read again after a change, whether or not it works out
    if let Some(kept) = READ.lock().map_err(|e| e.to_string())?.as_mut() {
        kept.remove(&name);
    }
    if value.is_empty() {
        return match e.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(err.to_string()),
        };
    }
    e.set_password(&value).map_err(|err| err.to_string())?;
    // Just typed in, so there is no need to ask for it back
    once(&READ, &name, || Ok(Some(value))).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_read_once() {
        let kept = Mutex::new(None);
        // A refusal and a missing key are asked about again
        assert!(once(&kept, "a", || Err("no".into())).is_err());
        assert_eq!(once(&kept, "a", || Ok(None)), Ok(None));
        assert_eq!(once(&kept, "a", || Ok(Some("x".into()))), Ok(Some("x".into())));
        assert_eq!(once(&kept, "a", || panic!("read twice")), Ok(Some("x".into())));
    }
}
