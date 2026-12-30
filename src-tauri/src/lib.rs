mod export;

use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use tauri::{Emitter, Manager, WindowEvent};

/// Ścieżka do pliku domyślnej konfiguracji (w katalogu konfiguracji systemu).
fn default_config_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("path error: {e}"))?;
    Ok(dir.join("default-config.json"))
}

/* =========================== EKSPORT =========================== */

#[tauri::command]
fn export_lua(request: Value) -> Result<String, String> {
    let req: export::ExportRequest =
        serde_json::from_value(request).map_err(|e| format!("invalid request: {e}"))?;
    Ok(export::generate(&req))
}

#[tauri::command]
fn export_conkyrc(request: Value) -> Result<String, String> {
    let req: export::ExportRequest =
        serde_json::from_value(request).map_err(|e| format!("invalid request: {e}"))?;
    Ok(export::generate_conkyrc(&req))
}

/* =========================== PLIKI =========================== */

#[tauri::command]
fn write_text_file(path: String, content: String) -> Result<(), String> {
    fs::write(&path, content).map_err(|e| format!("write error: {e}"))
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("read error: {e}"))
}

/* =========================== KONFIG DOMYŚLNY =========================== */

#[tauri::command]
fn load_default_config(app: tauri::AppHandle) -> Result<String, String> {
    let p = default_config_path(&app)?;
    if !p.exists() {
        return Ok(String::new());
    }
    fs::read_to_string(&p).map_err(|e| format!("load error: {e}"))
}

#[tauri::command]
fn save_default_config(app: tauri::AppHandle, content: String) -> Result<String, String> {
    let p = default_config_path(&app)?;
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("mkdir error: {e}"))?;
    }
    fs::write(&p, content).map_err(|e| format!("save error: {e}"))?;
    Ok(p.to_string_lossy().to_string())
}

/* =========================== WYKRYWANIE INTERFEJSU SIECIOWEGO =========================== */

#[tauri::command]
fn detect_network_interface() -> String {
    if let Ok(content) = fs::read_to_string("/proc/net/dev") {
        for line in content.lines().skip(2) {
            if let Some(name) = line.split(':').next() {
                let name = name.trim();
                if name.is_empty() {
                    continue;
                }
                if name == "lo" {
                    continue;
                }
                if name.starts_with("veth")
                    || name.starts_with("docker")
                    || name.starts_with("br-")
                    || name.starts_with("virbr")
                    || name.starts_with("tun")
                    || name.starts_with("tap")
                {
                    continue;
                }
                return name.to_string();
            }
        }
    }
    
    for candidate in ["wlan0", "eth0", "enp0s3", "wlp2s0", "enp3s0", "wlo1"] {
        let p = format!("/sys/class/net/{}", candidate);
        if std::path::Path::new(&p).exists() {
            return candidate.to_string();
        }
    }

    "wlan0".to_string()
}

/* =========================== START APLIKACJI =========================== */

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Przechwycenie zamknięcia okna – frontend decyduje czy zapisać
            if let Some(window) = app.get_webview_window("main") {
                let w = window.clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = w.emit("close-requested", ());
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            export_lua,
            export_conkyrc,
            write_text_file,
            read_text_file,
            load_default_config,
            save_default_config,
            detect_network_interface,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
