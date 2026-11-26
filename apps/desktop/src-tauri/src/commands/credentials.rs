//! Secrets (device token, invitation links) live in the OS credential store,
//! never in the WebView's storage.

use keyring::Entry;

const SERVICE: &str = "absolute-cinema";

fn entry(key: &str) -> Result<Entry, String> {
    let valid = !key.is_empty()
        && key.len() <= 80
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b':' | b'_' | b'-' | b'.'));
    if !valid {
        return Err("invalid credential key".into());
    }
    Entry::new(SERVICE, key).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn credential_get(key: String) -> Result<Option<String>, String> {
    match entry(&key)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn credential_set(key: String, value: String) -> Result<(), String> {
    entry(&key)?.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn credential_delete(key: String) -> Result<(), String> {
    match entry(&key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_keys_outside_the_allowed_alphabet() {
        for key in ["", "has space", "slash/key", &"a".repeat(81)] {
            assert!(entry(key).is_err(), "{key:?} should be rejected");
        }
        assert!(entry("invite:rm_0123abcd").is_ok());
    }
}
