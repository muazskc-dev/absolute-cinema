//! Same-media handshake: a sampled fingerprint (first 4 MiB + last 4 MiB + size),
//! so two people can confirm they hold the same file without uploading it.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

use serde::Serialize;
use sha2::{Digest, Sha256};

const SAMPLE: u64 = 4 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fingerprint {
    pub name: String,
    pub size_bytes: u64,
    pub fingerprint: String,
}

fn sample(path: &Path) -> Result<Fingerprint, String> {
    let mut file = File::open(path).map_err(|e| e.to_string())?;
    let size = file.metadata().map_err(|e| e.to_string())?.len();
    let mut hasher = Sha256::new();
    hasher.update(size.to_le_bytes());

    let mut head = Vec::new();
    file.by_ref().take(SAMPLE).read_to_end(&mut head).map_err(|e| e.to_string())?;
    hasher.update(&head);

    if size > SAMPLE {
        let tail_start = size.saturating_sub(SAMPLE).max(SAMPLE);
        file.seek(SeekFrom::Start(tail_start)).map_err(|e| e.to_string())?;
        let mut tail = Vec::new();
        file.take(SAMPLE).read_to_end(&mut tail).map_err(|e| e.to_string())?;
        hasher.update(&tail);
    }

    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "media".into());
    Ok(Fingerprint {
        name,
        size_bytes: size,
        fingerprint: hasher.finalize().iter().map(|b| format!("{b:02x}")).collect(),
    })
}

#[tauri::command]
pub async fn media_fingerprint(path: String) -> Result<Fingerprint, String> {
    tauri::async_runtime::spawn_blocking(move || sample(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn temp(name: &str, bytes: &[u8]) -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!("ac-fp-{}-{name}", std::process::id()));
        File::create(&path).unwrap().write_all(bytes).unwrap();
        path
    }

    #[test]
    fn same_bytes_match_and_a_tail_change_does_not() {
        let mut a = vec![7u8; (SAMPLE * 3) as usize];
        let b = a.clone();
        let (pa, pb) = (temp("a", &a), temp("b", &b));
        assert_eq!(sample(&pa).unwrap().fingerprint, sample(&pb).unwrap().fingerprint);

        *a.last_mut().unwrap() = 8;
        let pc = temp("c", &a);
        assert_ne!(sample(&pa).unwrap().fingerprint, sample(&pc).unwrap().fingerprint);
        for p in [pa, pb, pc] {
            let _ = std::fs::remove_file(p);
        }
    }

    #[test]
    fn small_files_are_hashed_whole() {
        let p = temp("small", b"hello");
        let fp = sample(&p).unwrap();
        assert_eq!(fp.size_bytes, 5);
        let _ = std::fs::remove_file(p);
    }
}
