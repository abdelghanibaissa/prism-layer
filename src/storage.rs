use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use directories::ProjectDirs;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WindowState {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub width: u32,
    pub height: u32,
    pub is_maximized: bool,
}

impl Default for WindowState {
    fn default() -> Self {
        Self {
            x: None,
            y: None,
            width: 1380,
            height: 860,
            is_maximized: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackgroundItem {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub media_type: String,
    pub mime: String,
    pub size: u64,
    #[serde(rename = "addedAt")]
    pub added_at: u64,
}

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub webview_dir: PathBuf,
    pub backgrounds_dir: PathBuf,
    pub config_file: PathBuf,
    pub profiles_file: PathBuf,
    pub window_state_file: PathBuf,
}

impl AppPaths {
    pub fn resolve() -> Self {
        let base = ProjectDirs::from("com", "discordlayer", "discord-layer-rs")
            .map(|p| p.data_dir().to_path_buf())
            .unwrap_or_else(|| std::env::temp_dir().join("discord-layer-rs"));

        let webview_dir = base.join("webview2-data");
        let backgrounds_dir = base.join("backgrounds");
        let _ = fs::create_dir_all(&webview_dir);
        let _ = fs::create_dir_all(&backgrounds_dir);

        Self {
            config_file: base.join("layer-config.json"),
            profiles_file: base.join("layer-profiles.json"),
            window_state_file: base.join("window-state.json"),
            webview_dir,
            backgrounds_dir,
        }
    }
}

pub fn mime_and_kind(ext: &str) -> Option<(&'static str, &'static str)> {
    match ext.to_ascii_lowercase().as_str() {
        "png" => Some(("image/png", "image")),
        "jpg" | "jpeg" => Some(("image/jpeg", "image")),
        "webp" => Some(("image/webp", "image")),
        "gif" => Some(("image/gif", "image")),
        "avif" => Some(("image/avif", "image")),
        "mp4" => Some(("video/mp4", "video")),
        "webm" => Some(("video/webm", "video")),
        _ => None,
    }
}

fn sanitize_filename(original_name: &str) -> Result<String, String> {
    let path = Path::new(original_name);
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .ok_or_else(|| "File has no extension".to_string())?;

    if mime_and_kind(&ext).is_none() {
        return Err(format!("Unsupported file type: .{ext}"));
    }

    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("wallpaper");

    let clean_stem: String = stem
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' {
                c
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .chars()
        .take(48)
        .collect();

    let safe_stem = if clean_stem.is_empty() {
        "wallpaper".to_string()
    } else {
        clean_stem
    };

    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() & 0xffff_ffff)
        .unwrap_or(0);

    Ok(format!("{nonce:08x}-{safe_stem}.{ext}"))
}

pub fn read_json_file(path: &Path, fallback: Value) -> Value {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or(fallback)
}

pub fn write_json_file(path: &Path, val: &Value) -> Result<(), String> {
    let text = serde_json::to_string_pretty(val).map_err(|e| e.to_string())?;
    fs::write(path, text).map_err(|e| e.to_string())
}

pub fn load_window_state(paths: &AppPaths) -> WindowState {
    fs::read_to_string(&paths.window_state_file)
        .ok()
        .and_then(|s| serde_json::from_str::<WindowState>(&s).ok())
        .unwrap_or_default()
}

pub fn save_window_state(paths: &AppPaths, state: &WindowState) {
    if let Ok(text) = serde_json::to_string_pretty(state) {
        let _ = fs::write(&paths.window_state_file, text);
    }
}

pub fn list_backgrounds(paths: &AppPaths) -> Vec<BackgroundItem> {
    let Ok(entries) = fs::read_dir(&paths.backgrounds_dir) else {
        return Vec::new();
    };

    let mut items: Vec<BackgroundItem> = entries
        .filter_map(|e| e.ok())
        .filter_map(|entry| {
            let meta = entry.metadata().ok()?;
            if !meta.is_file() {
                return None;
            }
            let file_name = entry.file_name().to_string_lossy().to_string();
            let ext = Path::new(&file_name).extension()?.to_str()?;
            let (mime, kind) = mime_and_kind(ext)?;

            let display_name = if file_name.len() > 9 && file_name.as_bytes()[8] == b'-' {
                file_name[9..].to_string()
            } else {
                file_name.clone()
            };

            let added_at = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);

            Some(BackgroundItem {
                id: file_name,
                name: display_name,
                media_type: kind.to_string(),
                mime: mime.to_string(),
                size: meta.len(),
                added_at,
            })
        })
        .collect();

    items.sort_by(|a, b| b.added_at.cmp(&a.added_at));
    items
}

fn safe_background_path(paths: &AppPaths, id: &str) -> Result<PathBuf, String> {
    let base_name = Path::new(id)
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid background ID".to_string())?;
    let target = paths.backgrounds_dir.join(base_name);
    if !target.starts_with(&paths.backgrounds_dir) {
        return Err("Invalid path".to_string());
    }
    Ok(target)
}

pub fn copy_background_file(paths: &AppPaths, source: &Path) -> Result<Value, String> {
    let orig_name = source
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid filename".to_string())?;
    let dest_name = sanitize_filename(orig_name)?;
    let ext = Path::new(&dest_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    let (mime, kind) = mime_and_kind(ext).ok_or_else(|| "Unsupported file type".to_string())?;

    let dest_path = paths.backgrounds_dir.join(&dest_name);
    fs::copy(source, &dest_path).map_err(|e| e.to_string())?;

    Ok(json!({
        "id": dest_name,
        "name": orig_name,
        "type": kind,
        "mime": mime,
        "backgrounds": list_backgrounds(paths)
    }))
}

pub fn save_background_base64(
    paths: &AppPaths,
    orig_name: &str,
    b64: &str,
) -> Result<Value, String> {
    let dest_name = sanitize_filename(orig_name)?;
    let ext = Path::new(&dest_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    let (mime, kind) = mime_and_kind(ext).ok_or_else(|| "Unsupported file type".to_string())?;

    let bytes = BASE64.decode(b64).map_err(|e| e.to_string())?;
    let dest_path = paths.backgrounds_dir.join(&dest_name);
    fs::write(&dest_path, bytes).map_err(|e| e.to_string())?;

    Ok(json!({
        "id": dest_name,
        "name": orig_name,
        "type": kind,
        "mime": mime,
        "backgrounds": list_backgrounds(paths)
    }))
}

pub fn read_background_base64(paths: &AppPaths, id: &str) -> Result<Value, String> {
    let target = safe_background_path(paths, id)?;
    if !target.exists() {
        return Err("Background file not found".to_string());
    }
    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");
    let (mime, kind) = mime_and_kind(ext).ok_or_else(|| "Unsupported file type".to_string())?;
    let bytes = fs::read(&target).map_err(|e| e.to_string())?;
    let b64 = BASE64.encode(bytes);

    Ok(json!({
        "id": id,
        "type": kind,
        "mime": mime,
        "base64": b64
    }))
}

pub fn delete_background_file(paths: &AppPaths, id: &str) -> Vec<BackgroundItem> {
    if let Ok(target) = safe_background_path(paths, id) {
        if target.exists() {
            let _ = fs::remove_file(target);
        }
    }
    list_backgrounds(paths)
}

#[cfg(target_os = "windows")]
pub fn get_windows_autostart() -> bool {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    std::process::Command::new("reg")
        .args([
            "query",
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
            "/v",
            "DiscordLayer",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[cfg(not(target_os = "windows"))]
pub fn get_windows_autostart() -> bool {
    false
}

#[cfg(target_os = "windows")]
pub fn set_windows_autostart(enabled: bool) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    if enabled {
        if let Ok(exe) = std::env::current_exe() {
            let value = format!("\"{}\"", exe.to_string_lossy());
            let _ = std::process::Command::new("reg")
                .args([
                    "add",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    "DiscordLayer",
                    "/t",
                    "REG_SZ",
                    "/d",
                    &value,
                    "/f",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        }
    } else {
        let _ = std::process::Command::new("reg")
            .args([
                "delete",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "DiscordLayer",
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
}

#[cfg(not(target_os = "windows"))]
pub fn set_windows_autostart(_enabled: bool) {}
