# Conky Graphical Editor

> Graphical editor for Conky configuration. Drag, arrange, export. No manual Lua authoring required.

[![Tauri](https://img.shields.io/badge/Tauri-2.x-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-1.75%2B-orange?logo=rust)](https://www.rust-lang.org)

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
