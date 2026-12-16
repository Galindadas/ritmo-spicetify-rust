![Ritmo Banner](banner.jpg)

# Ritmo Rust

A fast, minimal Spicetify theme + Rust/WASM custom app built as a lightweight everyday interface that works on **both Free and Premium** Spotify accounts without requiring Premium.

## 1-Click Install & Apply (Full Experience — Recommended)

Copy & paste this single command in Windows PowerShell to **download, install/update, and apply everything automatically** (10 themes + Rust/WASM Custom App + startup & auto-updater — **no Rust, Cargo, or Git required**, and cleans up temp files):

```powershell
irm https://raw.githubusercontent.com/Galindadas/ritmo-spicetify-rust/main/update.ps1 | iex
```

> **Note about Spicetify Marketplace:** Installing **Ritmo** from Marketplace → *Themes* only installs the visual theme (`user.css` + `color.ini`). To also get the Rust/WASM home page, custom sidebar, startup screen, and in-app update checker, run the one-line PowerShell installer above (or `.\install.ps1` if you cloned the repo).

## Screenshots

![Ritmo Main View](preview.jpg)

| 10 Built-in Themes | Startup Screen |
| :---: | :---: |
| ![Ritmo Themes](themes-preview.png) | ![Iniciando Ritmo](startup-preview.jpg) |

## What it does

- Provides a Ritmo home page inside Spotify and applies the Ritmo theme to
  the whole Spotify shell from startup, including the library, now-playing panel,
  and playback bar.
- Keeps a Rust-rendered transport available across Ritmo views for play/pause,
  previous and next, seek, and volume. The JavaScript bridge calls Spotify's
  player APIs. Spotify's player bar remains available to other extensions.
- Loads saved playlists, albums, artists, and podcasts with search and filters,
  including the Liked Songs and Your Episodes collections.
- The Rust-rendered sidebar opens collection details directly and marks the
  current collection. On Spotify layouts with a wide enough left panel, Ritmo
  shows its library. Use **Ver en Spotify** on the sidebar for Spotify's
  collection management, then **Biblioteca Ritmo** on the transport to return.
  Spotify still manages the containing panel, its width, and native editing.
  Categories request successive pages from Spotify. Search covers all loaded
  entries, and the grid reveals up to 48 more cards per click.
- Opens playlists and albums as track lists, and artists with their popular
  tracks. Track titles and rows play the song; each credited artist and album
  is a separate link to its own page. Click a row to select it, Ctrl/Command-click
  to toggle it, and Shift-click to select a range. The track number also toggles
  selection with a mouse or keyboard. Selected tracks can be added to the queue.
- Opens the Rust-rendered lyrics panel with **Letras** on the top bar, including
  inside collection views. It mirrors Spicy Lyrics with smooth line transitions
  and automatically falls back to **LRCLIB** when Spotify/Spicy Lyrics has no
  line timestamps.
- Includes a **Like (`♥`)** toggle on the hero card, **1-click play / double-click
  select** on track rows, **2×2 mosaic covers** for playlists without custom art,
  and keyboard shortcuts (`/` to search, `Esc` to close the theme picker or lyrics).
- Keeps Marketplace and existing extensions enabled; the active Spicetify theme
  is Ritmo's own, so another theme does not color the shell underneath it.
  Click the Ritmo icon in the top navigation to switch among Violeta, Oscuro,
  Blanco, Jade, Océano, Carmesí, Ámbar, Nórdico, Medianoche, and Crema. Ritmo saves the selected palette on this device.
- Leaves audio streaming to Spotify, so a Spotify Free account keeps its normal
  playback restrictions and ads. This app does not unlock Premium or use Soloist.
- Generates the page markup and escapes Spotify-provided text in Rust.
- Leaves high-frequency progress updates to Spotify's own player bar to avoid
  replacing Ritmo's page during hover and focus.
- Has no JavaScript packages, server, or external runtime dependencies.

## Extensions & Custom Apps

- **`ritmo-startup.js` (required, bundled)**: Registered automatically as a `subfiles_extension` of `ritmo-rust` in `app/manifest.json`. Opens Ritmo on startup, routes collection links into Ritmo, and handles the boot splash screen.
- **`marketplace` (recommended CustomApp)**: Kept enabled by `install.ps1` alongside `ritmo-rust`.
- **Spicy Lyrics (optional, required for synced lyrics)**: Can be installed automatically during `update.ps1` (or via Marketplace); Ritmo's **Letras** drawer mirrors its active lines when installed.
- **Other optional Marketplace extensions** (used in this setup): `adblockify` (ad blocking) and `Volume Percentage` (volume percentage indicator).

## Requirements

- Windows with Spotify desktop and Spicetify installed.
- Rust and Cargo.
- A working internet connection the first time, so `rustup` can install the
  `wasm32-unknown-unknown` target if it is missing.

## Build and install

Open PowerShell in this folder and run:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\install.ps1
```

The installer compiles `src/lib.rs` to WebAssembly, embeds the resulting module
in the Spicetify `index.js` host, copies the app to `%APPDATA%\spicetify\CustomApps\ritmo-rust`,
installs and activates the Ritmo theme, registers its startup code as a Spicetify `subfiles_extension`, and preserves the existing
Marketplace and extension entries, and applies Spicetify. Restart Spotify to
open Ritmo directly on launch. Spotify links to playlists, albums and artists
open those collections in Ritmo, including the album link on the playback bar.
Artist and album pages show the related releases supplied by Spotify.
Spicy Lyrics must remain installed through Marketplace
for its synchronized lines to appear in Ritmo.

To build without installing, run `.\build.ps1`; output appears in `dist\`, with the Spicetify theme under `dist\theme\`.

## Spicetify Marketplace

The repository root includes a Marketplace-compatible [manifest.json](manifest.json) pointing to `dist/theme/user.css` and `dist/theme/color.ini`.
To list the theme in Spicetify Marketplace:

1. Push this repository (including the compiled `dist/` folder) to a public GitHub repository on branch `main`.
2. Fork `spicetify/marketplace` and add your GitHub repository to the Marketplace theme list via Pull Request.
3. For the full Rust/WASM CustomApp (`ritmo-rust`) + startup extension (`ritmo-startup.js`), use `.\install.ps1`.

## Architecture

```text
Spotify desktop (existing Free or Premium account)
└── Spicetify page host (small JavaScript + React bridge)
    ├── reads/controls the existing Spotify player via Spicetify.Player
    └── passes track state to Rust/WASM
        └── generates the Ritmo interface markup and presentation
```

Spicetify's custom-app loader requires a JavaScript `index.js`, so the app is not
literally 100% Rust. Rust owns the rendered page, formatting, and escaping; the
JavaScript adapter handles mounting, library/player events, Spotify's player
API, and reading the visible Spicy Lyrics lines. The Spicy Lyrics timing engine
remains its extension's code; Ritmo owns the mirrored lyrics presentation.
Spotify still owns the playback service and some shell behavior. `RootlistAPI`
and the category/track APIs are internal Spotify client APIs, so Spotify
updates may change them.

## Development

Edit `src/lib.rs` for the Rust-rendered interface. Edit `app/index.js` only for
the Spicetify integration bridge. Edit `app/style.css` for Ritmo's page and
`app/ritmo-theme.css` for the full Spotify skin.
Run `.\build.ps1` after changes; `dist\` contains the installable app files.
