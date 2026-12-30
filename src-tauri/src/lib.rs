mod export;

use serde_json::Value;
use std::fs;
use std::path::PathBuf;

#[tauri::command]
fn export_lua(request: Value) -> Result<String, String> {
    let req: export::ExportRequest =
        serde_json::from_value(request).map_err(|e| format!("invalid request: {e}"))?;
    Ok(export::generate(&req))
}

#[tauri::command]
fn write_text_file(path: String, content: String) -> Result<(), String> {
    fs::write(&path, content).map_err(|e| format!("Nie udało się zapisać pliku: {e}"))
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Nie udało się odczytać pliku: {e}"))
}

fn default_config_path() -> PathBuf {
    let base = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("conky-editor").join("default-config.json")
}

#[tauri::command]
fn load_default_config() -> Result<Option<String>, String> {
    let p = default_config_path();
    if !p.exists() {
        return Ok(None);
    }
    fs::read_to_string(&p)
        .map(Some)
        .map_err(|e| format!("Nie udało się odczytać konfiguracji: {e}"))
}

#[tauri::command]
fn save_default_config(content: String) -> Result<String, String> {
    let p = default_config_path();
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Nie udało się utworzyć katalogu: {e}"))?;
    }
    fs::write(&p, content).map_err(|e| format!("Nie udało się zapisać konfiguracji: {e}"))?;
    Ok(p.to_string_lossy().to_string())
}

pub fn run() {
    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
            std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
        }
        if std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_none() {
            std::env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
        }
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            export_lua,
            write_text_file,
            read_text_file,
            load_default_config,
            save_default_config
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
