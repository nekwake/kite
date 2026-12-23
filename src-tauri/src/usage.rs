//! Claude usage limits. Claude Code hands its 5-hour and 7-day rate-limit usage
//! to status line commands; Kite's status line command saves that JSON to
//! ~/.kite/claude-usage.json and Kite shows it. Turning it on edits
//! ~/.claude/settings.json (after a backup) and never replaces another status line.

use serde::Serialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MARKER: &str = "kite-claude-usage";

fn kite_dir() -> Result<PathBuf, String> {
    crate::platform::home_dir().map(|h| h.join(".kite")).ok_or("Kullanıcı klasörü bulunamadı".into())
}

fn settings_path() -> Result<PathBuf, String> {
    crate::platform::home_dir()
        .map(|h| h.join(".claude").join("settings.json"))
        .ok_or("Kullanıcı klasörü bulunamadı".into())
}

fn read_settings() -> Result<Value, String> {
    match std::fs::read_to_string(settings_path()?) {
        Ok(s) => serde_json::from_str(&s).map_err(|e| format!("~/.claude/settings.json okunamadı: {e}")),
        Err(_) => Ok(json!({})),
    }
}

fn write_settings(v: &Value) -> Result<(), String> {
    let path = settings_path()?;
    if path.exists() {
        std::fs::copy(&path, path.with_extension("json.kite-backup")).map_err(|e| e.to_string())?;
    } else if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(v).map_err(|e| e.to_string())?;
    std::fs::write(path, text + "\n").map_err(|e| e.to_string())
}

fn is_ours(settings: &Value) -> bool {
    settings
        .pointer("/statusLine/command")
        .and_then(Value::as_str)
        .is_some_and(|c| c.contains(MARKER))
}

/// The status line command: save stdin (Claude's JSON) atomically, print nothing
fn install_script() -> Result<String, String> {
    let dir = kite_dir()?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if cfg!(windows) {
        let out = dir.join("claude-usage.json");
        Ok(format!(
            "powershell -NoProfile -Command \"$input | Out-File -Encoding utf8 '{}'\" # {MARKER}",
            out.display()
        ))
    } else {
        let script = dir.join(format!("{MARKER}.sh"));
        let text = "#!/bin/sh\n# Written by Kite: keeps Claude Code's usage limits for Kite's status bar\n\
             d=\"$HOME/.kite\"; mkdir -p \"$d\"\n\
             cat > \"$d/claude-usage.json.tmp\" && mv \"$d/claude-usage.json.tmp\" \"$d/claude-usage.json\"\n\
             # New sessions report no limits at first, so the last report that had them is kept too\n\
             if grep -q '\"rate_limits\"' \"$d/claude-usage.json\"; then\n\
             cp \"$d/claude-usage.json\" \"$d/claude-limits.json.tmp\" && mv \"$d/claude-limits.json.tmp\" \"$d/claude-limits.json\"\nfi\n";
        if std::fs::read_to_string(&script).is_ok_and(|s| s == text) {
            return Ok(script.to_string_lossy().into_owned());
        }
        std::fs::write(&script, text).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
        }
        Ok(script.to_string_lossy().into_owned())
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    enabled: bool,
    /// Another status line is configured, so Kite won't install its own
    other_status_line: bool,
    rate_limits: Option<Value>,
    /// Unix seconds when Claude Code last refreshed the data
    updated: Option<u64>,
}

fn modified(file: &Path) -> u64 {
    std::fs::metadata(file)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs())
}

fn limits_in(file: &Path) -> Option<Value> {
    let text = std::fs::read_to_string(file).ok()?;
    let data: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    data.get("rate_limits").filter(|v| !v.is_null()).cloned()
}

/// A new session reports no limits until its first reply, and that report replaces the
/// previous one, so the last report with limits is kept beside it. Reports from before
/// `since` belong to another account.
fn known_limits(dir: &Path, since: u64) -> Option<Value> {
    let (now, last) = (dir.join("claude-usage.json"), dir.join("claude-limits.json"));
    let fresh = |f: &Path| if modified(f) >= since { limits_in(f) } else { None };
    if let Some(v) = fresh(&now) {
        // The macOS script keeps the copy itself; Windows' one-liner doesn't
        if modified(&now) > modified(&last) {
            let _ = std::fs::copy(&now, &last);
        }
        return Some(v);
    }
    fresh(&last)
}

/// When the signed-in account was last seen to change (Unix seconds); 0 if it never did
fn account_since(dir: &Path, email: Option<&str>, now: u64) -> u64 {
    let file = dir.join("claude-account");
    let saved = std::fs::read_to_string(&file).unwrap_or_default();
    let (who, since) = saved.split_once('\n').unwrap_or(("", "0"));
    let since = since.trim().parse().unwrap_or(0);
    match email {
        Some(e) if e != who => {
            let since = if who.is_empty() { 0 } else { now };
            let _ = std::fs::write(&file, format!("{e}\n{since}"));
            since
        }
        _ => since,
    }
}

#[tauri::command]
pub async fn claude_usage() -> Result<Usage, String> {
    let settings = read_settings()?;
    let enabled = is_ours(&settings);
    let dir = kite_dir()?;
    if enabled && cfg!(unix) {
        // Installs from an older Kite get the current script
        let _ = install_script();
    }
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let since = account_since(&dir, crate::accounts::claude_email().as_deref(), now);
    let rate_limits = known_limits(&dir, since);
    let updated = Some(modified(&dir.join("claude-usage.json"))).filter(|&t| t > 0);
    Ok(Usage {
        enabled,
        other_status_line: !enabled && settings.get("statusLine").is_some(),
        rate_limits,
        updated,
    })
}

#[tauri::command]
pub async fn claude_usage_enable() -> Result<(), String> {
    let mut settings = read_settings()?;
    if settings.get("statusLine").is_some() && !is_ours(&settings) {
        return Err("Claude Code'da zaten bir status line ayarlı; Kite onu değiştirmiyor.".into());
    }
    let command = install_script()?;
    settings["statusLine"] = json!({ "type": "command", "command": command });
    write_settings(&settings)
}

#[tauri::command]
pub async fn claude_usage_disable() -> Result<(), String> {
    let mut settings = read_settings()?;
    if is_ours(&settings) {
        if let Some(obj) = settings.as_object_mut() {
            obj.remove("statusLine");
        }
        write_settings(&settings)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limits_survive_a_new_session_but_not_a_new_account() {
        let dir = std::env::temp_dir().join(format!("kite-limits-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let report = |v: Value| std::fs::write(dir.join("claude-usage.json"), v.to_string()).unwrap();
        assert_eq!(known_limits(&dir, 0), None);
        let limits = json!({ "five_hour": { "used_percentage": 42 } });
        report(json!({ "rate_limits": limits }));
        assert_eq!(known_limits(&dir, 0), Some(limits.clone()));
        report(json!({ "model": "x" }));
        assert_eq!(known_limits(&dir, 0), Some(limits));

        assert_eq!(account_since(&dir, Some("a@x"), 100), 0);
        assert_eq!(account_since(&dir, None, 150), 0);
        let later = modified(&dir.join("claude-usage.json")) + 5;
        assert_eq!(account_since(&dir, Some("b@x"), later), later);
        assert_eq!(account_since(&dir, Some("b@x"), later + 9), later);
        assert_eq!(known_limits(&dir, later), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
