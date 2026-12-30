# Conky Graphical Editor

> Graphical editor for Conky configuration. Drag, arrange, export. No manual Lua authoring required.

[![Tauri](https://img.shields.io/badge/Tauri-2.x-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-1.75%2B-orange?logo=rust)](https://www.rust-lang.org)

---

## Table of contents

- [Project status](#project-status)
- [Features](#features)
- [25 default assets](#25-default-assets)
- [Requirements](#requirements)
- [Installation and first run](#installation-and-first-run)
- [Integration with Conky](#integration-with-conky)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Project structure](#project-structure)
- [Project philosophy](#project-philosophy)
- [Contributing](#contributing)
- [License](#license)
- [Acknowledgements](#acknowledgements)

---

## Project status

The project is feature complete and suitable for daily use. The application can be used to create, edit, and export Conky configurations without knowledge of Lua.

Internationalization is not implemented yet. The interface is currently available only in Polish. Contributions for English and other language translations are welcome.

---

## Features

- Drag and drop blocks from the library onto the desktop, with snapping to edges, centers, and equal spacing
- Single and multiple selection with Shift and Ctrl, plus color-based grouping
- Alignment, distribution, and merging of blocks into larger compositions
- Color palette: create named colors such as `accent` and `white`, edit names and HEX values
- Typography tool: create named fonts such as `bold` and `small`, and use them in blocks
- Live preview: canvas renders text with DPI awareness, graphs, and bars
- Export to Lua (`conky.config` and `conky.text`) and to traditional `conkyrc`
- Project save and load in JSON format, plus session autosave every 30 seconds
- Exit confirmation when there are unsaved changes
- Undo and redo with a 30-step history
- Keyboard shortcuts for common operations
- Automatic network interface detection on Linux: `wlan0`, `enp0s3`, `wlp2s0`, and similar names
- 25 default blocks (assets) ready for immediate use

---

## 25 default assets

The project contains 25 ready-to-use blocks in `src/blocks.json`. All use a uniform size of 350x60 px and a minimalist color palette: white, black, gray, and accent.

| Category | Blocks |
|----------|--------|
| Time | Large clock, Clock with line, Date and week |
| System | CPU total, CPU usage, CPU temperature, CPU per core, RAM, Swap, Load, GPU temperature and fan, Uptime, System information (kernel and host), Battery |
| Disk | Disk usage, Disk free and used, Disk pie chart |
| Network | Network (IP and speeds), Network total transfer |
| Processes | Top processes by CPU, Top processes by RAM |
| Other | Weather, Directory tree (`tree`), ASCII image (`img2txt`), Audio and volume |

Each block can be edited, duplicated, or removed. New blocks can also be created from scratch.

---

## Requirements

- Rust and Cargo: [rustup.rs](https://rustup.rs)
- Tauri CLI: `cargo install tauri-cli --locked`
- Linux (Debian/Ubuntu):
  ```bash
  sudo apt install libwebkit2gtk-4.0-dev libgtk-3-dev libayatana-appindicator3-dev
  ```
- Windows: WebView2, usually already installed on Windows 10 and 11
- macOS: Xcode Command Line Tools (`xcode-select --install`)
- Optional tools for advanced blocks: `curl`, `tree`, `caca-utils` (`img2txt`), `nvidia-smi`

---

## Installation and first run

### 1. Clone the repository

```bash
git clone https://github.com/Uszak1/conky_grafical_editor
cd conky_grafical_editor
```

### 2. Install dependencies

```bash
# Tauri CLI, if not installed yet
cargo install tauri-cli --locked
```

### 3. Run in development mode

```bash
cargo tauri dev
```

### 4. Build a production version

```bash
cargo tauri build
```

The resulting binaries are placed in `src-tauri/target/release/bundle/`. On Linux this includes `.deb` or `.AppImage`, on Windows `.msi`, and on macOS `.dmg`.

---

## Integration with Conky

After selecting **Export Lua** or **Export conkyrc**, the editor generates a ready configuration file. Use it as follows.

### Option A: Lua configuration (`conky.conf`)

1. In the editor, select **Export Lua**, then **Save to file**, and save as `~/.config/conky/conky.conf`.
2. Start Conky:
   ```bash
   conky -c ~/.config/conky/conky.conf
   ```
3. Optionally add it to autostart at `~/.config/autostart/conky.desktop`:
   ```ini
   [Desktop Entry]
   Type=Application
   Name=Conky
   Exec=conky -c ~/.config/conky/conky.conf -d
   ```

### Option B: Traditional `conkyrc`

1. In the editor, select **Export conkyrc**, then **Save to file**, and save as `~/.conkyrc`.
2. Start Conky:
   ```bash
   conky
   ```
   Conky loads `~/.conkyrc` automatically.

### Option C: Quick test without saving

1. Select **Export Lua** or **Export conkyrc**.
2. Copy the content with **Copy to clipboard**.
3. Paste it into a temporary file and run:
   ```bash
   conky -c /tmp/test.conf -d
   ```
4. To stop Conky:
   ```bash
   killall conky
   ```

### Integration notes

- Network interface: if the interface on your system is named `wlp2s0` instead of `wlan0`, the editor detects the correct name on Linux. It can also be changed manually in the block editor.
- Font DPI: the DPI value can be set in Settings. The default is 72, which is typical for Conky. If fonts in Conky differ from the preview, try 96.
- Graphs: export supports `cpugraph`, `memgraph`, `upspeedgraph`, `downspeedgraph`, `loadgraph`, `execgraph`, `fs_bar`, `cpubar`, `membar`, and `battery_bar`.
- `exec` and `execi`: weather, `tree`, and `img2txt` blocks require the corresponding tools (`curl`, `tree`, `caca-utils`). Verify that they work in a terminal before adding a block.
- Multiple monitors: change `alignment` to `top_left`, `top_right`, `bottom_left`, or similar values in Settings.

---

## Keyboard shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+Z` | Undo |
| `Ctrl+Shift+Z` | Redo |
| `Ctrl+C` / `Ctrl+V` | Copy and paste selected objects |
| `Ctrl+D` | Duplicate selected objects |
| `Ctrl+S` | Save project |
| `Ctrl+Shift+S` | Save as |
| `Ctrl+Shift+E` | Export Lua |
| `Ctrl+G` | Group, cycling through group colors |
| `Ctrl+E` | Edit block definition |
| `Ctrl+N` | New block |
| `Delete` | Delete selected objects |
| `Alt+drag` on object | Move without guide lines |
| `Alt+drag` on background | Pan the canvas view |
| `Escape` | Deselect, close modal, or cancel |

---

## Project structure

```text
conky_grafical_editor/
├── src/                       # Frontend: vanilla JS, CSS, HTML
│   ├── main.js                # Editor logic
│   ├── index.html             # UI skeleton
│   ├── style.css              # Dark theme
│   └── blocks.json            # 25 default blocks, theme, and config
├── src-tauri/                 # Rust backend, Tauri 2
│   ├── src/
│   │   ├── lib.rs             # Tauri commands: export, files, interface detection
│   │   └── export.rs          # Lua and conkyrc generator
│   ├── Cargo.toml
│   └── tauri.conf.json
└── README.md
```

---

## Project philosophy

> Your desktop is governed by imagination, not syntax.  
> Conky provides the raw power. This editor provides the tools to use it without fighting documentation.  
> Each block is a building block. Arrange them so that your desktop tells your story.

---

## Contributing

The project is open to pull requests. The most needed contributions are:

- Internationalization and translations. The interface is currently Polish only.
- New blocks. Add them to `src/blocks.json` and submit a pull request.
- Bug reports through GitHub Issues.
- Documentation, examples, tutorials, and screenshots.

---

## License

No license has been selected yet. If you want to add one, propose it in Issues or in a pull request. MIT is a suggested option.

---

## Acknowledgements

- Tauri for lightweight desktop applications
- Conky for continued development and maintenance
- Everyone who tests the application and reports issues

---

Build a desktop that inspires you.
