// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::sync::Mutex;
use tauri::{Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

/// The markdown file the app was launched with (from the OS "open with" / CLI arg).
struct OpenedFile(Mutex<Option<String>>);

/// Extract the first markdown file path from a set of CLI arguments.
fn file_from_args(args: &[String]) -> Option<String> {
    args.iter()
        .skip(1)
        .map(|a| a.strip_prefix("file://").unwrap_or(a).to_string())
        .find(|a| {
            let l = a.to_lowercase();
            !a.starts_with('-') && (l.ends_with(".md") || l.ends_with(".markdown"))
        })
}

#[tauri::command]
fn get_opened_file(state: State<OpenedFile>) -> Option<String> {
    state.0.lock().unwrap().clone()
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn pick_file(app: tauri::AppHandle) -> Option<String> {
    // Async command => runs off the main thread, so blocking_pick_file is safe here.
    app.dialog()
        .file()
        .add_filter("Markdown", &["md", "markdown"])
        .blocking_pick_file()
        .map(|f| f.to_string())
}

fn main() {
    tauri::Builder::default()
        // Must be the first plugin. Forwards a file opened while the app is already
        // running to the existing window instead of spawning a second instance.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(path) = file_from_args(&argv) {
                let _ = app.emit("open-file", path);
            }
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
            app.manage(OpenedFile(Mutex::new(file_from_args(&args))));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_opened_file,
            read_text_file,
            pick_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
