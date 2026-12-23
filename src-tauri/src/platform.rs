//! The few places where macOS and Windows differ. Paths cross to the UI with
//! forward slashes on every platform, so the frontend only ever splits on "/".

use std::path::{Path, PathBuf};
use std::process::Command;

/// A path for the UI: forward slashes, no `\\?\` prefix
pub fn path_str(p: &Path) -> String {
    norm(p.to_string_lossy().into_owned())
}

pub fn norm(s: String) -> String {
    if cfg!(windows) {
        s.replace('\\', "/")
    } else {
        s
    }
}

/// `canonicalize` without Windows' `\\?\C:\…` verbatim prefix
pub fn canonicalize(p: impl AsRef<Path>) -> std::io::Result<PathBuf> {
    dunce::canonicalize(p)
}

/// A command that doesn't flash a console window on Windows
pub fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from)
}

/// The user's shell: a login $SHELL on macOS, PowerShell on Windows
pub fn default_shell() -> (String, Vec<String>) {
    if cfg!(windows) {
        let pwsh = crate::accounts::find_cli("pwsh");
        (pwsh.unwrap_or_else(|| "powershell.exe".into()), vec!["-NoLogo".into()])
    } else {
        (std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into()), vec!["-l".into()])
    }
}

/// Shells the user can choose for new terminals, the default one first
pub fn shells() -> Vec<String> {
    let mut list = vec![default_shell().0];
    let more: Vec<String> = if cfg!(windows) {
        ["powershell.exe", "cmd.exe"].map(String::from).to_vec()
    } else {
        let known = std::fs::read_to_string("/etc/shells").unwrap_or_default();
        let listed = known.lines().map(str::trim).filter(|l| l.starts_with('/')).map(String::from);
        // Homebrew's fish is often missing from /etc/shells
        listed.chain(["/opt/homebrew/bin/fish", "/usr/local/bin/fish"].map(String::from)).filter(|p| Path::new(p).exists()).collect()
    };
    for s in more {
        if !list.contains(&s) {
            list.push(s);
        }
    }
    list
}

/// The chosen shell if it is still installed, otherwise the default one
pub fn shell_or_default(choice: Option<String>) -> (String, Vec<String>) {
    match choice.filter(|c| shells().contains(c)) {
        Some(c) if cfg!(windows) => {
            let args = if c.eq_ignore_ascii_case("cmd.exe") { vec![] } else { vec!["-NoLogo".into()] };
            (c, args)
        }
        Some(c) => (c, vec!["-l".into()]),
        None => default_shell(),
    }
}

/// Shows a file in Finder / Explorer
pub fn reveal(path: &str) -> std::io::Result<()> {
    if cfg!(windows) {
        command("explorer").arg(format!("/select,{}", path.replace('/', "\\"))).spawn().map(|_| ())
    } else {
        command("open").args(["-R", path]).status().map(|_| ())
    }
}

#[cfg(test)]
mod shell_tests {
    use super::*;

    #[test]
    fn a_missing_shell_falls_back() {
        let list = shells();
        assert_eq!(list[0], default_shell().0);
        assert_eq!(shell_or_default(Some("/yok/fish".into())), default_shell());
        assert_eq!(shell_or_default(None), default_shell());
        let last = list.last().unwrap().clone();
        assert_eq!(shell_or_default(Some(last.clone())).0, last);
    }
}
