mod media;

use media::{AudioPreview, ConvertJob, ConvertResult, FileInfo, Tools};
use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    LogicalPosition, LogicalSize, Manager, Position, Size,
};

fn tools(app: &tauri::AppHandle) -> Tools {
    let resource_dir = app.path().resource_dir().ok();
    Tools::resolve(resource_dir.as_deref())
}

#[tauri::command]
fn probe(app: tauri::AppHandle, path: String) -> Result<FileInfo, String> {
    media::probe_file(&tools(&app), &path)
}

#[tauri::command]
fn convert(app: tauri::AppHandle, job: ConvertJob) -> Result<ConvertResult, String> {
    media::convert_file(&tools(&app), job)
}

#[tauri::command]
fn thumbnail(app: tauri::AppHandle, path: String) -> Result<String, String> {
    media::thumbnail(&tools(&app), &path)
}

#[tauri::command]
fn audio_preview(app: tauri::AppHandle, path: String) -> Result<AudioPreview, String> {
    media::audio_preview(&tools(&app), &path)
}

/// Place the popover just below the tray icon and reveal it.
fn position_and_show(win: &tauri::WebviewWindow, rect: &tauri::Rect) {
    let scale = win.scale_factor().unwrap_or(1.0);
    let win_w = win
        .outer_size()
        .map(|s| s.to_logical::<f64>(scale).width)
        .unwrap_or(400.0);
    let pos = match rect.position {
        Position::Physical(p) => LogicalPosition::new(p.x as f64 / scale, p.y as f64 / scale),
        Position::Logical(p) => p,
    };
    let size = match rect.size {
        Size::Physical(s) => LogicalSize::new(s.width as f64 / scale, s.height as f64 / scale),
        Size::Logical(s) => s,
    };
    let x = (pos.x + size.width / 2.0 - win_w / 2.0).max(4.0);
    let y = pos.y + size.height + 4.0;
    let _ = win.set_position(LogicalPosition::new(x, y));
    let _ = win.show();
    let _ = win.set_focus();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![probe, convert, thumbnail, audio_preview])
        .setup(|app| {
            // Load the icon explicitly — default_window_icon() can be None in dev,
            // which yields an invisible tray. Embedded PNG works in dev and release.
            let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/32x32.png"))
                .expect("tray icon should decode");

            let open_item =
                tauri::menu::MenuItem::with_id(app, "open", "Open Converter", true, None::<&str>)?;
            let quit_item = tauri::menu::PredefinedMenuItem::quit(app, Some("Quit Converter"))?;
            let sep = tauri::menu::PredefinedMenuItem::separator(app)?;
            let menu = tauri::menu::Menu::with_items(app, &[&open_item, &sep, &quit_item])?;

            TrayIconBuilder::with_id("converter-tray")
                .tooltip("Converter")
                .icon(icon)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| {
                    if event.id().as_ref() == "open" {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                })
                // Left-click toggles the popover. We intentionally do NOT hide on
                // focus loss: starting a drag from Finder blurs the popover, and
                // hiding then would cancel the drop. Close via the icon or the × button.
                .on_tray_icon_event(|tray, event| {
                    let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        rect,
                        ..
                    } = event
                    else {
                        return;
                    };
                    let app = tray.app_handle();
                    let Some(win) = app.get_webview_window("tray") else {
                        return;
                    };
                    if win.is_visible().unwrap_or(false) {
                        let _ = win.hide();
                    } else {
                        position_and_show(&win, &rect);
                    }
                })
                .build(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
