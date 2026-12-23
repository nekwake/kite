use serde::Serialize;

const HIDDEN: &[&str] = &[".git", ".DS_Store"];
const MAX_FILE_SIZE: u64 = 10 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    name: String,
    path: String,
    is_dir: bool,
}

#[tauri::command]
pub async fn read_dir(path: String) -> Result<Vec<Entry>, String> {
    let mut entries: Vec<Entry> = std::fs::read_dir(&path)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().into_owned();
            if HIDDEN.contains(&name.as_str()) {
                return None;
            }
            // path().is_dir() follows symlinks, so linked folders stay expandable
            let path = e.path();
            Some(Entry {
                is_dir: path.is_dir(),
                path: crate::platform::path_str(&path),
                name,
            })
        })
        .collect();
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

#[tauri::command]
pub async fn read_file(path: String) -> Result<String, String> {
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > MAX_FILE_SIZE {
        return Err("Dosya çok büyük (10 MB üstü)".into());
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    if bytes.iter().take(8000).any(|&b| b == 0) {
        return Err("İkili (binary) dosya açılamaz".into());
    }
    String::from_utf8(bytes).map_err(|_| "Dosya UTF-8 değil".into())
}

#[derive(Serialize)]
pub struct ProjectFile {
    /// Where the file really is, relative to the project, with links followed
    relative: String,
    contents: String,
}

/// Reads a file for a chat model: only from inside the project, links and `..` included
#[tauri::command]
pub async fn read_project_file(root: String, path: String) -> Result<ProjectFile, String> {
    // The system's own message could name folders outside the project
    let missing = |_| "Dosya bulunamadı".to_string();
    let root = crate::platform::canonicalize(root).map_err(missing)?;
    let file = crate::platform::canonicalize(root.join(path)).map_err(missing)?;
    let relative = file.strip_prefix(&root).map_err(|_| "Dosya projenin dışında")?;
    let relative = crate::platform::path_str(relative);
    let contents = read_file(crate::platform::path_str(&file)).await?;
    Ok(ProjectFile { relative, contents })
}

#[tauri::command]
pub async fn write_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(&path, contents).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn initial_dir() -> Option<String> {
    // `open -a Kite --args <dir>` or `kite <dir>` passes the folder as the first argument
    let arg = std::env::args().nth(1)?;
    let path = crate::platform::canonicalize(arg).ok()?;
    path.is_dir().then(|| crate::platform::path_str(&path))
}

#[tauri::command]
pub async fn create_file(path: String) -> Result<(), String> {
    if std::path::Path::new(&path).exists() {
        return Err("Bu adla bir dosya zaten var".into());
    }
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_dir(path: String) -> Result<(), String> {
    if std::path::Path::new(&path).exists() {
        return Err("Bu adla bir klasör zaten var".into());
    }
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn rename_path(from: String, to: String) -> Result<(), String> {
    if std::path::Path::new(&to).exists() {
        return Err("Hedefte aynı adla bir öğe var".into());
    }
    std::fs::rename(&from, &to).map_err(|e| e.to_string())
}

/// Moves to the macOS Trash, so a delete can be undone from Finder
#[tauri::command]
pub async fn trash_path(path: String) -> Result<(), String> {
    trash::delete(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn reveal_in_finder(path: String) -> Result<(), String> {
    crate::platform::reveal(&path).map_err(|e| e.to_string())
}

const MAX_IMAGE_SIZE: u64 = 25 * 1024 * 1024;

/// A binary file (an image) as base64, for showing it in the UI
#[tauri::command]
pub async fn read_file_base64(path: String) -> Result<String, String> {
    use base64::Engine;
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > MAX_IMAGE_SIZE {
        return Err("Dosya çok büyük (25 MB üstü)".into());
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn chat_reads_stay_inside_the_project() {
        let base = std::env::temp_dir().join(format!("kite-fs-{}", std::process::id()));
        let root = base.join("proje");
        std::fs::create_dir_all(root.join("src")).unwrap();
        std::fs::create_dir_all(base.join("proje-2")).unwrap();
        std::fs::write(root.join("src/a.txt"), "icerik").unwrap();
        std::fs::write(root.join(".env"), "x").unwrap();
        std::fs::write(base.join("disari.txt"), "gizli").unwrap();
        std::fs::write(base.join("proje-2/b.txt"), "gizli").unwrap();
        std::os::unix::fs::symlink(base.join("disari.txt"), root.join("link.txt")).unwrap();
        std::os::unix::fs::symlink(root.join(".env"), root.join("masum.txt")).unwrap();

        let read = |p: &str| {
            tauri::async_runtime::block_on(read_project_file(root.to_string_lossy().into_owned(), p.to_string()))
        };
        assert_eq!(read("src/a.txt").ok().unwrap().contents, "icerik");
        assert_eq!(read("./src/../src/a.txt").ok().unwrap().relative, "src/a.txt");
        assert_eq!(read(&root.join("src/a.txt").to_string_lossy()).ok().unwrap().relative, "src/a.txt");
        assert_eq!(read("masum.txt").ok().unwrap().relative, ".env");
        for outside in ["../disari.txt", "../proje-2/b.txt", "link.txt", "/etc/hosts", "yok.txt"] {
            assert!(read(outside).is_err(), "{outside}");
        }
        std::fs::remove_dir_all(&base).unwrap();
    }
}
