# Universal Video Downloader

A standalone, fully local Windows desktop app (Electron + React + Framer Motion) that
downloads HD, watermark-free videos from YouTube, TikTok, Instagram, X/Twitter, Facebook,
and hundreds of other sites, powered by `yt-dlp` and `ffmpeg`. No servers, no accounts,
no telemetry — everything runs on your PC.

---

## 1. Features

- **Instant analysis** — paste a URL, get title, thumbnail, uploader, duration, and
  available qualities (1080p / 720p / etc.) plus an MP3 audio-only option.
- **Built-in preview player** before you commit to a download.
- **Glassmorphism dark UI** with Framer Motion transitions and an animated circular
  progress ring during downloads.
- **Saves directly to your Downloads folder** (or wherever you choose to modify it).
- **Packaged as a single Windows `.exe` installer** — `yt-dlp.exe` and `ffmpeg.exe`
  are bundled inside, the end user does not need to install anything separately.

---

## 2. Folder Structure

Create a folder named `universal-video-downloader` and lay out the files exactly like this:

```
universal-video-downloader/
├── package.json
├── vite.config.js
├── .gitignore
├── build/
│   └── icon.ico                <-- you provide this (see step 5)
├── resources/
│   └── bin/                    <-- auto-filled by "npm run fetch-binaries"
│       ├── yt-dlp.exe
│       └── ffmpeg.exe
├── scripts/
│   └── fetch-binaries.js
├── electron/
│   ├── main.js
│   ├── preload.js
│   └── services/
│       └── downloader.js
└── src/
    ├── index.html
    ├── main.jsx
    ├── App.jsx
    ├── styles.css
    └── components/
        └── CircularProgress.jsx
```

Every file's full content is provided below/above in this delivery — copy each one into
the matching path.

---

## 3. Prerequisites

- **Node.js 18+** and **npm** — https://nodejs.org
- Windows 10/11 for the final build (you can develop on macOS/Linux too, but the
  `.exe` target is built for Windows; cross-building from macOS/Linux to Windows works
  via `electron-builder` as long as **Wine** is installed on non-Windows hosts).
- Git (optional, for version control).

---

## 4. Install Dependencies

Open a terminal in the project root:

```bash
npm install
```

This installs:
- **Runtime:** `react`, `react-dom`, `framer-motion`, `yt-dlp-wrap`
- **Dev/build:** `electron`, `electron-builder`, `vite`, `@vitejs/plugin-react`,
  `ffmpeg-static`, `concurrently`, `cross-env`, `wait-on`

---

## 5. Add an App Icon

`electron-builder` needs `build/icon.ico` (256x256 recommended) to brand the installer
and the `.exe`. Create or download a `.ico` file and place it at:

```
build/icon.ico
```

If you skip this, remove the `"icon": "build/icon.ico"` line from the `win` section of
`package.json`, and electron-builder will use its default icon instead.

---

## 6. Fetch `yt-dlp.exe` and `ffmpeg.exe`

These binaries are what actually do the downloading/transcoding. Run:

```bash
npm run fetch-binaries
```

This script:
1. Downloads the latest `yt-dlp.exe` from the official yt-dlp GitHub releases.
2. Copies the `ffmpeg.exe` binary bundled by the `ffmpeg-static` npm package into
   `resources/bin/ffmpeg.exe`.

You should now see both files inside `resources/bin/`. This step is also run
automatically whenever you execute `npm run build` (see step 8).

> **Note:** `yt-dlp-wrap` (used at runtime for progress-event parsing) also needs
> `resources/bin/yt-dlp.exe` present in **development** mode, so run this command
> before `npm run dev` the first time too.

---

## 7. Run in Development Mode

```bash
npm run dev
```

This concurrently:
- Starts the Vite dev server for the React renderer at `http://localhost:5173`
- Waits for it to be ready, then launches Electron pointing at that dev server

You should see the glassmorphism app window open. Paste a video URL and click
**Analyze** to test the full flow end-to-end (this uses the real `yt-dlp.exe`
binary, so make sure step 6 was completed).

---

## 8. Build the Final Windows `.exe`

Once you're happy with the app:

```bash
npm run build
```

This runs, in order:
1. `fetch-binaries` — ensures `yt-dlp.exe`/`ffmpeg.exe` are present and current
2. `vite build` — compiles the React app into `dist/`
3. `electron-builder --win` — packages everything (Electron runtime, `dist/`,
   `electron/`, and `resources/bin/*` as `extraResources`) into a single NSIS
   Windows installer

When it finishes, look inside the `release/` folder:

```
release/
└── Universal Video Downloader Setup 1.0.0.exe
```

Double-click that installer on any Windows machine — it installs the app with a
desktop shortcut and Start Menu entry, no Node.js, Python, or Electron required on
the target machine, because everything (Electron runtime + yt-dlp + ffmpeg) is bundled
inside.

---

## 9. How It Works (Architecture)

```
┌─────────────────────────┐        IPC (contextBridge)        ┌──────────────────────────┐
│   React Renderer (UI)   │ <--------------------------------> │  Electron Main Process    │
│  App.jsx, CircularProg. │   window.api.fetchMetadata(url)    │  main.js                 │
│  Framer Motion anims    │   window.api.downloadVideo(...)    │  services/downloader.js  │
└─────────────────────────┘                                     └────────────┬─────────────┘
                                                                               │ spawns
                                                                               ▼
                                                              ┌────────────────────────────┐
                                                              │ resources/bin/yt-dlp.exe    │
                                                              │ resources/bin/ffmpeg.exe    │
                                                              └────────────────────────────┘
```

- `electron/services/downloader.js` wraps `yt-dlp-wrap`, resolving the correct binary
  path whether the app is running in dev mode (`resources/bin`) or packaged
  (`process.resourcesPath/bin`).
- `metadata:fetch` runs `yt-dlp --dump-single-json` under the hood to extract title,
  thumbnail, duration, uploader, and a ranked list of available video-format heights,
  deduplicated to the top 5 resolutions plus an MP3 audio-only option.
- `download:start` runs `yt-dlp -f <formatId>+bestaudio --merge-output-format mp4`
  (or `-x --audio-format mp3` for audio), streaming `--newline` progress events that
  are parsed by `yt-dlp-wrap` and forwarded to the renderer via
  `download:progress` IPC events, driving the animated `<CircularProgress />` ring.
- Files save straight into the OS **Downloads** folder (`app.getPath('downloads')`).
  Change `getDownloadsDir()` in `downloader.js` if you'd like a custom folder or a
  save-dialog prompt instead.

---

## 10. Customization Tips

- **Change save location / add a "Save As" dialog:** swap `app.getPath('downloads')`
  in `electron/services/downloader.js` for `dialog.showSaveDialog(...)`.
- **Add more quality options:** adjust the `.slice(0, 5)` limit in
  `fetchMetadata()` inside `downloader.js`.
- **Theme colors:** all colors are CSS variables at the top of `src/styles.css`
  (`--accent`, `--accent-2`, `--accent-3`, `--bg-1`, `--bg-2`).
- **Auto-update yt-dlp:** since sites change frequently, you can re-run
  `npm run fetch-binaries` periodically and rebuild to ship the latest yt-dlp version,
  which keeps extraction working as platforms update their pages.

---

## 11. Legal Note

Only download content you own or have the right to download (e.g., your own uploads,
public-domain material, or content whose license/platform terms permit it). Respect
each platform's Terms of Service and applicable copyright law in your jurisdiction.

---

## 12. Troubleshooting

| Problem | Fix |
|---|---|
| `yt-dlp binary not found` error | Run `npm run fetch-binaries` again; confirm `resources/bin/yt-dlp.exe` exists. |
| Blank window in dev mode | Make sure `npm run dev:renderer` (Vite) is actually running on port 5173 before Electron loads — `npm run dev` handles this via `wait-on` automatically. |
| Build fails on macOS/Linux targeting Windows | Install Wine (`brew install wine-stable` or your distro's package) since `electron-builder --win` needs it for NSIS packaging on non-Windows hosts. |
| Download fails for a specific site | The site likely changed its page structure; update yt-dlp via `npm run fetch-binaries` and rebuild — yt-dlp ships near-daily fixes for site extractors. |
| Antivirus flags the built `.exe` | This is a common false-positive with Electron + yt-dlp bundles; code-sign the installer with a purchased certificate for production distribution to avoid this. |

---

You now have the complete source for a production-ready, offline Universal Video
Downloader that builds into a single Windows installer `.exe`.
