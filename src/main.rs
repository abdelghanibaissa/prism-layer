#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod icon;
mod storage;

use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Write},
    net::{TcpListener, TcpStream},
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};
use storage::{
    copy_background_file, delete_background_file, get_windows_autostart, list_backgrounds,
    load_window_state, read_background_base64, read_json_file, save_background_base64,
    save_window_state, set_windows_autostart, write_json_file, AppPaths,
};
use tao::{
    dpi::{LogicalSize, PhysicalPosition, PhysicalSize},
    event::{Event, StartCause, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy},
    window::{Icon as WindowIcon, WindowBuilder},
};
use tray_icon::{
    menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem},
    Icon as TrayIconImage, MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent,
};
use wry::{NewWindowResponse, WebContext, WebViewBuilder};
#[cfg(target_os = "windows")]
use wry::WebViewBuilderExtWindows;

const DISCORD_URL: &str = "https://discord.com/app";
const SINGLE_INSTANCE_ADDR: &str = "127.0.0.1:47829";
#[cfg(target_os = "windows")]
const LOW_RAM_BROWSER_ARGS: &str = concat!(
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,Translate,OptimizationHints,InterestFeedContentSuggestions,MediaRouter,msEdgeSmartScreen,HeavyAdIntervention ",
    "--autoplay-policy=no-user-gesture-required ",
    "--disable-extensions ",
    "--disable-background-networking ",
    "--disable-sync ",
    "--disable-component-update ",
    "--disable-default-apps ",
    "--disable-domain-reliability ",
    "--no-pings ",
    "--renderer-process-limit=1 ",
    "--disk-cache-size=33554432 ",
    "--media-cache-size=16777216 ",
    "--js-flags=--max-old-space-size=256"
);

const DEFAULTS_JS: &str = include_str!("../ui/defaults.js");
const CSS_ENGINE_JS: &str = include_str!("../ui/css-engine.js");
const RUST_BRIDGE_JS: &str = include_str!("../ui/rust-bridge.js");
const LAYER_UI_JS: &str = include_str!("../ui/layer-ui.js");

#[derive(Debug)]
enum UserEvent {
    TrayIcon(TrayIconEvent),
    Menu(MenuEvent),
    EvalJs(String),
    ShowWindow,
    ApplyWindowPrefs {
        always_on_top: bool,
        close_to_tray: bool,
    },
}

#[derive(Debug, Clone)]
struct DesktopPrefs {
    close_to_tray: bool,
    always_on_top: bool,
}

#[derive(Debug, Deserialize)]
struct IpcMessage {
    id: u64,
    cmd: String,
    #[serde(default)]
    payload: Value,
}

fn build_init_script() -> String {
    format!(
        r#"(function(){{
  if (!window.location || !window.location.hostname || !window.location.hostname.endsWith('discord.com')) return;
  if (window.__discordLayerBooted) return;
  window.__discordLayerBooted = true;
  (function(){{
{DEFAULTS_JS}
  }})();
  (function(){{
{CSS_ENGINE_JS}
  }})();
  (function(){{
{RUST_BRIDGE_JS}
  }})();
  (function(){{
{LAYER_UI_JS}
  }})();
}})();"#
    )
}

fn js_safe_json(val: &Value) -> String {
    serde_json::to_string(val)
        .unwrap_or_else(|_| "null".to_string())
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029")
}

fn send_ipc_reply(proxy: &EventLoopProxy<UserEvent>, id: u64, result: Result<Value, String>) {
    let script = match result {
        Ok(val) => format!(
            "window.__dlRustResolve && window.__dlRustResolve({}, true, {});",
            id,
            js_safe_json(&val)
        ),
        Err(err) => format!(
            "window.__dlRustResolve && window.__dlRustResolve({}, false, {});",
            id,
            js_safe_json(&Value::String(err))
        ),
    };
    let _ = proxy.send_event(UserEvent::EvalJs(script));
}

fn dispatch_ipc(
    msg: &IpcMessage,
    paths: &AppPaths,
    prefs: &Arc<Mutex<DesktopPrefs>>,
    proxy: &EventLoopProxy<UserEvent>,
) -> Result<Value, String> {
    match msg.cmd.as_str() {
        "get_state" => {
            let config = read_json_file(&paths.config_file, json!({}));
            let profiles = read_json_file(&paths.profiles_file, json!([]));
            let backgrounds = list_backgrounds(paths);
            Ok(json!({
                "config": config,
                "profiles": profiles,
                "backgrounds": backgrounds
            }))
        }
        "save_config" => {
            write_json_file(&paths.config_file, &msg.payload)?;
            let close_to_tray = msg
                .payload
                .get("closeToTray")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let always_on_top = msg
                .payload
                .get("alwaysOnTop")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if let Ok(mut guard) = prefs.lock() {
                guard.close_to_tray = close_to_tray;
                guard.always_on_top = always_on_top;
            }
            let _ = proxy.send_event(UserEvent::ApplyWindowPrefs {
                always_on_top,
                close_to_tray,
            });
            Ok(msg.payload.clone())
        }
        "save_profiles" => {
            let arr = if msg.payload.is_array() {
                msg.payload.clone()
            } else {
                json!([])
            };
            write_json_file(&paths.profiles_file, &arr)?;
            Ok(arr)
        }
        "pick_background" => {
            let picked = rfd::FileDialog::new()
                .set_title("Choose a Background Image, GIF, or Video")
                .add_filter(
                    "Images & Videos",
                    &["png", "jpg", "jpeg", "webp", "gif", "avif", "mp4", "webm"],
                )
                .pick_file();
            match picked {
                Some(file_path) => copy_background_file(paths, &file_path),
                None => Ok(Value::Null),
            }
        }
        "upload_background_base64" => {
            let name = msg
                .payload
                .get("name")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing filename".to_string())?;
            let b64 = msg
                .payload
                .get("base64")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing file data".to_string())?;
            save_background_base64(paths, name, b64)
        }
        "get_background_data" => {
            let id = msg
                .payload
                .get("id")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Missing background id".to_string())?;
            read_background_base64(paths, id)
        }
        "delete_background" => {
            let id = msg
                .payload
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let updated = delete_background_file(paths, id);
            Ok(json!(updated))
        }
        "export_css" => {
            let css = msg
                .payload
                .get("css")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let target = rfd::FileDialog::new()
                .set_title("Export Discord Layer CSS Theme")
                .set_file_name("discord-layer.theme.css")
                .add_filter("CSS Theme", &["css"])
                .save_file();
            match target {
                Some(path) => {
                    std::fs::write(&path, css).map_err(|e| e.to_string())?;
                    Ok(json!({ "saved": true, "filePath": path.to_string_lossy() }))
                }
                None => Ok(json!({ "saved": false })),
            }
        }
        "open_backgrounds_folder" => {
            let _ = open::that(&paths.backgrounds_dir);
            Ok(json!(true))
        }
        "get_desktop_prefs" => {
            let (close_to_tray, always_on_top) = prefs
                .lock()
                .map(|g| (g.close_to_tray, g.always_on_top))
                .unwrap_or((true, false));
            Ok(json!({
                "closeToTray": close_to_tray,
                "alwaysOnTop": always_on_top,
                "openAtLogin": get_windows_autostart()
            }))
        }
        "set_desktop_prefs" => {
            let mut close_to_tray = true;
            let mut always_on_top = false;
            if let Ok(mut guard) = prefs.lock() {
                if let Some(v) = msg.payload.get("closeToTray").and_then(|v| v.as_bool()) {
                    guard.close_to_tray = v;
                }
                if let Some(v) = msg.payload.get("alwaysOnTop").and_then(|v| v.as_bool()) {
                    guard.always_on_top = v;
                }
                close_to_tray = guard.close_to_tray;
                always_on_top = guard.always_on_top;
            }
            if let Some(v) = msg.payload.get("openAtLogin").and_then(|v| v.as_bool()) {
                set_windows_autostart(v);
            }
            let _ = proxy.send_event(UserEvent::ApplyWindowPrefs {
                always_on_top,
                close_to_tray,
            });
            Ok(json!({
                "closeToTray": close_to_tray,
                "alwaysOnTop": always_on_top,
                "openAtLogin": get_windows_autostart()
            }))
        }
        other => Err(format!("Unknown command: {other}")),
    }
}

fn handle_ipc_request(
    msg: IpcMessage,
    paths: AppPaths,
    prefs: Arc<Mutex<DesktopPrefs>>,
    proxy: EventLoopProxy<UserEvent>,
) {
    let result = dispatch_ipc(&msg, &paths, &prefs, &proxy);
    send_ipc_reply(&proxy, msg.id, result);
}

fn persist_window_bounds(window: &tao::window::Window, paths: &AppPaths) {
    if window.is_minimized() || !window.is_visible() {
        return;
    }
    let is_maximized = window.is_maximized();
    let mut state = load_window_state(paths);
    state.is_maximized = is_maximized;
    if !is_maximized {
        let size = window.inner_size();
        if size.width >= 400 && size.height >= 300 {
            state.width = size.width;
            state.height = size.height;
        }
        if let Ok(pos) = window.outer_position() {
            state.x = Some(pos.x);
            state.y = Some(pos.y);
        }
    }
    save_window_state(paths, &state);
}

fn update_config_bool(paths: &AppPaths, key: &str, value: bool) {
    let mut cfg = read_json_file(&paths.config_file, json!({}));
    if let Some(obj) = cfg.as_object_mut() {
        obj.insert(key.to_string(), Value::Bool(value));
        let _ = write_json_file(&paths.config_file, &cfg);
    }
}

fn spawn_instance_listener(listener: TcpListener, proxy: EventLoopProxy<UserEvent>) {
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let _ = stream.set_read_timeout(Some(Duration::from_millis(300)));
            let mut line = String::new();
            let mut reader = BufReader::new(&stream);
            if reader.read_line(&mut line).is_ok() && line.trim() == "DISCORD_LAYER_SHOW" {
                let mut s = stream;
                let _ = s.write_all(b"OK\n");
                let _ = proxy.send_event(UserEvent::ShowWindow);
            }
        }
    });
}

fn main() -> wry::Result<()> {
    // Check if another Discord Layer instance is already running (e.g. minimized in tray)
    let instance_listener = match TcpListener::bind(SINGLE_INSTANCE_ADDR) {
        Ok(listener) => Some(listener),
        Err(_) => {
            if let Ok(addr) = SINGLE_INSTANCE_ADDR.parse() {
                if let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_millis(250))
                {
                    let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
                    let _ = stream.write_all(b"DISCORD_LAYER_SHOW\n");
                    let mut resp = String::new();
                    let mut reader = BufReader::new(stream);
                    if reader.read_line(&mut resp).is_ok() && resp.trim() == "OK" {
                        return Ok(());
                    }
                }
            }
            None
        }
    };

    let paths = AppPaths::resolve();
    let initial_cfg = read_json_file(&paths.config_file, json!({}));
    let initial_close_to_tray = initial_cfg
        .get("closeToTray")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let initial_always_on_top = initial_cfg
        .get("alwaysOnTop")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let prefs = Arc::new(Mutex::new(DesktopPrefs {
        close_to_tray: initial_close_to_tray,
        always_on_top: initial_always_on_top,
    }));

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();

    if let Some(listener) = instance_listener {
        spawn_instance_listener(listener, event_loop.create_proxy());
    }

    let tray_proxy = event_loop.create_proxy();
    TrayIconEvent::set_event_handler(Some(move |event| {
        let _ = tray_proxy.send_event(UserEvent::TrayIcon(event));
    }));

    let menu_proxy = event_loop.create_proxy();
    MenuEvent::set_event_handler(Some(Arc::new(move |event| {
        let _ = menu_proxy.send_event(UserEvent::Menu(event));
    })));

    // Build window icon & restore saved bounds
    let win_rgba = icon::generate_rgba_icon(64);
    let win_icon = WindowIcon::from_rgba(win_rgba, 64, 64).ok();
    let saved_win = load_window_state(&paths);

    let window = WindowBuilder::new()
        .with_title("Discord Layer")
        .with_inner_size(PhysicalSize::new(
            saved_win.width.max(940),
            saved_win.height.max(600),
        ))
        .with_min_inner_size(LogicalSize::new(940.0, 600.0))
        .with_window_icon(win_icon)
        .with_always_on_top(initial_always_on_top)
        .build(&event_loop)
        .expect("Failed to create Discord Layer window");

    if let (Some(x), Some(y)) = (saved_win.x, saved_win.y) {
        let on_screen = window.available_monitors().any(|m| {
            let mp = m.position();
            let ms = m.size();
            x + 80 >= mp.x
                && x <= mp.x + ms.width as i32 - 80
                && y + 40 >= mp.y
                && y <= mp.y + ms.height as i32 - 40
        });
        if on_screen {
            window.set_outer_position(PhysicalPosition::new(x, y));
        }
    }
    if saved_win.is_maximized {
        window.set_maximized(true);
    }

    // Build system tray & menu
    let tray_menu = Menu::new();
    let show_item = MenuItem::new("Show Discord Layer", true, None);
    let studio_item = MenuItem::new("Open Layer Studio (Ctrl+Shift+L)", true, None);
    let zen_item = MenuItem::new("Toggle Zen Mode (Ctrl+Shift+Z)", true, None);
    let blur_item = MenuItem::new("Toggle Privacy Blur (Ctrl+Shift+B)", true, None);
    let night_item = MenuItem::new("Toggle Night Eye-Care (Ctrl+Shift+N)", true, None);
    let always_on_top_item = CheckMenuItem::new("Always on Top", true, initial_always_on_top, None);
    let close_to_tray_item = CheckMenuItem::new("Close to Tray", true, initial_close_to_tray, None);
    let quit_item = MenuItem::new("Quit Discord Layer", true, None);

    let _ = tray_menu.append(&show_item);
    let _ = tray_menu.append(&studio_item);
    let _ = tray_menu.append(&PredefinedMenuItem::separator());
    let _ = tray_menu.append(&zen_item);
    let _ = tray_menu.append(&blur_item);
    let _ = tray_menu.append(&night_item);
    let _ = tray_menu.append(&PredefinedMenuItem::separator());
    let _ = tray_menu.append(&always_on_top_item);
    let _ = tray_menu.append(&close_to_tray_item);
    let _ = tray_menu.append(&PredefinedMenuItem::separator());
    let _ = tray_menu.append(&quit_item);

    let tray_rgba = icon::generate_rgba_icon(32);
    let tray_img = TrayIconImage::from_rgba(tray_rgba, 32, 32).expect("Valid tray icon RGBA");
    let _tray_icon = TrayIconBuilder::new()
        .with_menu(Box::new(tray_menu))
        .with_tooltip("Discord Layer (Rust)")
        .with_icon(tray_img)
        .build()
        .ok();

    // Persistent WebView2 context (keeps Discord login saved across restarts)
    let mut web_context = WebContext::new(Some(paths.webview_dir.clone()));
    let init_script = build_init_script();

    let ipc_paths = paths.clone();
    let ipc_prefs = Arc::clone(&prefs);
    let ipc_proxy = event_loop.create_proxy();

    let mut builder = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_url(DISCORD_URL)
        .with_devtools(cfg!(debug_assertions))
        .with_initialization_script(&init_script)
        .with_ipc_handler(move |request| {
            let body = request.body().clone();
            let paths_clone = ipc_paths.clone();
            let prefs_clone = Arc::clone(&ipc_prefs);
            let proxy_clone = ipc_proxy.clone();
            thread::spawn(move || {
                if let Ok(msg) = serde_json::from_str::<IpcMessage>(&body) {
                    handle_ipc_request(msg, paths_clone, prefs_clone, proxy_clone);
                }
            });
        })
        .with_new_window_req_handler(|url, _features| {
            if url.starts_with("https://discord.com") || url.starts_with("https://accounts.google.com")
            {
                return NewWindowResponse::Allow;
            }
            if url.starts_with("http://") || url.starts_with("https://") {
                let _ = open::that(&url);
            }
            NewWindowResponse::Deny
        });

    #[cfg(target_os = "windows")]
    {
        builder = builder.with_additional_browser_args(LOW_RAM_BROWSER_ARGS);
    }

    let webview = builder.build(&window)?;

    let show_window = |w: &tao::window::Window| {
        w.set_minimized(false);
        w.set_visible(true);
        w.set_focus();
    };

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        let _keep_tray = &_tray_icon;

        match event {
            Event::NewEvents(StartCause::Init) => {}
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                persist_window_bounds(&window, &paths);
                let close_to_tray = prefs.lock().map(|g| g.close_to_tray).unwrap_or(true);
                if close_to_tray && _tray_icon.is_some() {
                    window.set_visible(false);
                    let _ = webview.evaluate_script(
                        "window.__dlRustShortcut && window.__dlRustShortcut('trim-memory');",
                    );
                } else {
                    *control_flow = ControlFlow::Exit;
                }
            }
            Event::WindowEvent {
                event: WindowEvent::Resized(_) | WindowEvent::Moved(_),
                ..
            } => {
                persist_window_bounds(&window, &paths);
            }
            Event::UserEvent(UserEvent::ShowWindow) => {
                show_window(&window);
            }
            Event::UserEvent(UserEvent::EvalJs(script)) => {
                let _ = webview.evaluate_script(&script);
            }
            Event::UserEvent(UserEvent::ApplyWindowPrefs {
                always_on_top,
                close_to_tray,
            }) => {
                window.set_always_on_top(always_on_top);
                always_on_top_item.set_checked(always_on_top);
                close_to_tray_item.set_checked(close_to_tray);
            }
            Event::UserEvent(UserEvent::TrayIcon(tray_ev)) => match tray_ev {
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
                | TrayIconEvent::DoubleClick { .. } => {
                    show_window(&window);
                }
                _ => {}
            },
            Event::UserEvent(UserEvent::Menu(menu_ev)) => {
                let id = menu_ev.id();
                if id == show_item.id() {
                    show_window(&window);
                } else if id == studio_item.id() {
                    show_window(&window);
                    let _ = webview.evaluate_script(
                        "window.__dlRustShortcut && window.__dlRustShortcut('toggle-drawer');",
                    );
                } else if id == zen_item.id() {
                    let _ = webview.evaluate_script(
                        "window.__dlRustShortcut && window.__dlRustShortcut('toggle-zen');",
                    );
                } else if id == blur_item.id() {
                    let _ = webview.evaluate_script(
                        "window.__dlRustShortcut && window.__dlRustShortcut('toggle-privacy');",
                    );
                } else if id == night_item.id() {
                    let _ = webview.evaluate_script(
                        "window.__dlRustShortcut && window.__dlRustShortcut('toggle-night');",
                    );
                } else if id == always_on_top_item.id() {
                    let next = always_on_top_item.is_checked();
                    if let Ok(mut g) = prefs.lock() {
                        g.always_on_top = next;
                    }
                    window.set_always_on_top(next);
                    update_config_bool(&paths, "alwaysOnTop", next);
                    let _ = webview.evaluate_script(
                        "window.__dlRustShortcut && window.__dlRustShortcut('sync-state');",
                    );
                } else if id == close_to_tray_item.id() {
                    let next = close_to_tray_item.is_checked();
                    if let Ok(mut g) = prefs.lock() {
                        g.close_to_tray = next;
                    }
                    update_config_bool(&paths, "closeToTray", next);
                    let _ = webview.evaluate_script(
                        "window.__dlRustShortcut && window.__dlRustShortcut('sync-state');",
                    );
                } else if id == quit_item.id() {
                    persist_window_bounds(&window, &paths);
                    *control_flow = ControlFlow::Exit;
                }
            }
            _ => {}
        }
    });
}
