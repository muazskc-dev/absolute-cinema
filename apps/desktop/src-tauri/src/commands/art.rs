//! Film frames for room cards. They are captured by mpv on this device and never
//! leave it. The webview names a room; it never supplies a path.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use tauri::{AppHandle, Manager, State};

use crate::media::MpvManager;

/// A 4K frame at JPEG quality 70 stays well under this.
const MAX_ART_BYTES: u64 = 4 * 1024 * 1024;

fn art_file(dir: &Path, room_id: &str) -> Result<PathBuf, String> {
    let valid = room_id.strip_prefix("rm_").is_some_and(|rest| {
        (1..=61).contains(&rest.len()) && rest.bytes().all(|b| b.is_ascii_alphanumeric())
    });
    if !valid {
        return Err("invalid room id".into());
    }
    Ok(dir.join(format!("{room_id}.jpg")))
}

fn room_art_path(app: &AppHandle, room_id: &str) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("room-art");
    art_file(&dir, room_id)
}

fn data_url(path: &Path) -> Result<Option<String>, String> {
    let size = match std::fs::metadata(path) {
        Ok(metadata) => metadata.len(),
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
    };
    if size > MAX_ART_BYTES {
        return Ok(None);
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    Ok(Some(format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes))))
}

#[tauri::command]
pub async fn room_art_capture(
    app: AppHandle,
    state: State<'_, MpvManager>,
    room_id: String,
) -> Result<String, String> {
    let path = room_art_path(&app, &room_id)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    state.screenshot(&path).await.map_err(|e| e.to_string())?;
    data_url(&path)?.ok_or_else(|| "no frame was captured".into())
}

#[tauri::command]
pub async fn room_art_read(app: AppHandle, room_id: String) -> Result<Option<String>, String> {
    data_url(&room_art_path(&app, &room_id)?)
}

#[tauri::command]
pub async fn room_art_delete(app: AppHandle, room_id: String) -> Result<(), String> {
    match std::fs::remove_file(room_art_path(&app, &room_id)?) {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(error.to_string()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn art_paths_stay_inside_the_art_directory() {
        let dir = std::path::Path::new("art");
        assert_eq!(art_file(dir, "rm_0123abcd").unwrap(), dir.join("rm_0123abcd.jpg"));
        let long = format!("rm_{}", "a".repeat(62));
        for id in ["", "rm_", "usr_0123", "rm_../x", "rm_a/b", "rm_a\\b", "rm_a.b", "C:rm_a", long.as_str()] {
            assert!(art_file(dir, id).is_err(), "{id:?} should be rejected");
        }
    }
}
