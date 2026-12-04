# ✨ Discord Layer (Rust + WebView2)

A lightweight, native **Rust** desktop customization layer that runs in front of Discord — upload custom image, GIF, or looping video wallpapers, tune frosted glassmorphism, boost text & people readability, and enjoy everyday desktop comfort features without shipping Electron.

![Rust](https://img.shields.io/badge/Rust-Native-orange?logo=rust)
![WebView2](https://img.shields.io/badge/Engine-WebView2-0078D7)
![License: MIT](https://img.shields.io/badge/License-MIT-blue)
![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-lightgrey)

---

## Highlights

- **Single Tiny Native Binary (~5–8 MB)**: Built with pure Rust (`tao` + `wry` + `tray-icon` + `rfd`) using Windows' built-in Edge WebView2 engine instead of bundling Chromium/Electron.
- **Custom Image, GIF & Video Wallpapers**: Drag-and-drop or browse for local `PNG`, `JPG`, `WEBP`, `GIF`, `AVIF`, `MP4`, or `WebM` backgrounds (or paste any image URL). Served locally via zero-CSP `blob:` URLs with lazy thumbnail loading and automatic memory cleanup.
- **Live Customization Studio (`Ctrl + Shift + L`)**: Isolated Shadow DOM drawer that updates Discord in real time without touching Discord's server APIs:
  - **Background Studio**: Personal wallpaper gallery, 6 built-in themes (*Aurora Night*, *Cyber Glass*, *Sakura Mist*, *Emerald Mist*, *Golden Ember*, *Obsidian Clean*), **Behind UI (Glass)** or **In Front of App** overlay mode, blur/brightness/saturation/dim/tint sliders, ambient particles (**🔥 Golden Embers**, **❄️ Soft Snow**, **✨ Twinkling Stars**), and auto-rotating **Wallpaper Slideshow**.
  - **Glass & Readability**: Smart opaque-panel clearing for Discord's Visual Refresh (including Voice Call participant cards, Friends list, DMs, Members with nameplates, `@mention` autocomplete popups, embeds, and User Settings), **High-Contrast Text & People Cards**, accent color overrides, custom Google/system fonts, Floating Glass Islands, and corner roundness.
  - **Performance & Comfort**:
    - **Low-RAM / Gaming Mode ⚡**: Strips heavy per-panel GPU `backdrop-filter` layers, caps WebView2 caches & V8 heap, and trims memory automatically when minimized to tray.
    - **System Tray + Close-to-Tray + Single-Instance Lock**: Clicking your Desktop/Taskbar shortcut restores your running tray window instead of spawning duplicates.
    - **Remember Window Size & Monitor**, **Always on Top**, and **Launch with Windows**.
    - **Auto-Hide `✨ Layer` Pill**, **Hover-to-Expand Sidebars**, **Night Eye-Care Mode (`Ctrl + Shift + N`)**, **Zen / Focus Mode (`Ctrl + Shift + Z`)**, **Privacy / Streamer Blur (`Ctrl + Shift + B`)**, and declutter toggles.
  - **Profiles & CSS Export**: Save/load named looks, write live Custom CSS, or export a standalone `.theme.css`.

---

## Quick Start (Windows 10 / 11)

### Option 1 — Download Prebuilt Release (Easiest, No Rust Needed)

1. Download **`DiscordLayer-v1.0.0-win64.zip`** from the **[Releases](../../releases/latest)** page.
2. Extract the folder anywhere permanent (e.g. `C:\Users\You\DiscordLayer`).
3. Double-click **`discord-layer.exe`** — or run **`Create-Desktop-Shortcut.bat`** to add a Desktop & Start Menu icon (you can pin it to your Taskbar!).
4. Sign in to Discord once, then press **`Ctrl + Shift + L`** (or hover the bottom-right ✨ pill) to upload wallpapers and customize everything!

### Option 2 — Build From Source

#### Prerequisites
- [Rust & Cargo](https://rustup.rs/) (with MSVC Build Tools)
- Microsoft Edge WebView2 Runtime (pre-installed on Windows 11 and most Windows 10 PCs)

```powershell
git clone https://github.com/<your-username>/discord-layer.git
cd discord-layer
cargo build --release
powershell -NoProfile -ExecutionPolicy Bypass -File .\install-shortcut.ps1
Start-Process .\target\release\discord-layer.exe
```

Or double-click `build-and-run.bat` to build, install shortcuts, and launch automatically.

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl + Shift + L` | Open / close Discord Layer Studio |
| `Ctrl + Shift + N` | Toggle Night Eye-Care Mode |
| `Ctrl + Shift + Z` | Toggle Zen / Focus Mode |
| `Ctrl + Shift + B` | Toggle Privacy / Streamer Blur |
| `Ctrl + Shift + R` | Reload Discord |
| `Esc` | Close Studio drawer |

---

## Project Architecture

```text
discord-layer-rs/
├── Cargo.toml               # Native Rust dependencies & LTO/strip release profile
├── src/
│   ├── main.rs              # tao window, wry WebView2, single-instance lock, system tray & IPC
│   ├── storage.rs           # Config, profiles, window-state memory, local backgrounds & startup reg
│   └── icon.rs              # Procedural RGBA app & tray icon generator
├── ui/
│   ├── defaults.js          # Default configuration & built-in presets
│   ├── css-engine.js        # Dynamic CSS generator for Discord Visual Refresh & VC tiles
│   ├── rust-bridge.js       # WebView2 IPC adapter & lazy blob: wallpaper cache
│   └── layer-ui.js          # Shadow DOM Customization Studio, smart panel clearer & particles
├── assets/
│   ├── discord-layer.ico    # Multi-size Windows shortcut icon
│   └── icon.png             # App icon
├── install-shortcut.ps1     # Desktop & Start Menu shortcut creator
└── build-and-run.bat        # One-click Windows build & launch script
```

---

## Disclaimer

Discord Layer is an independent, **100% local visual customization** wrapper. It does **not** access Discord tokens, call Discord APIs, automate user actions, or unlock/bypass paid Discord Nitro features. Discord is a trademark of Discord Inc.; this project is not affiliated with or endorsed by Discord Inc.

## License

MIT — see [LICENSE](LICENSE).
