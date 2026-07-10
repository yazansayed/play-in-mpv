# Files Index

This file provides a dense, semantic mapping of the codebase files for LLMs to quickly determine which files are relevant for specific tasks.

---

## Extension Files

### `extension/manifest.json`
- **Type:** Chrome Extension Manifest (v3)
- **Role:** Configuration file defining extension metadata, permissions, resources, and entry points.
- **Key Metadata & Integration:** 
  - Required Permissions: `webRequest`, `webNavigation`, `nativeMessaging`, `tabs`, `scripting`, `storage` for all URLs (`<all_urls>`).
  - Service Worker: `extension/background.js`
  - Action Popup: `extension/popup.html` / `extension/popup.js`

### `extension/background.js`
- **Type:** JavaScript (Web Extension Service Worker)
- **Role:** Central state manager, HTTP request traffic sniffer, and IPC message bridge to the native python host.
- **Key Implementations:**
  - **State & Storage Persistence:** Syncs local state variables (`tabStreams`, `tabSubs`, `downloads`, `extensionEnabled`, `clearOnNavigation`) to `chrome.storage.local` to survive service worker sleep cycles.
  - **Stream Detection & Sniffing:** Hooks `chrome.webRequest.onBeforeSendHeaders` to match `.m3u8`, `.mpd`, and `.mp4` streams, and subtitle tracks (`.vtt`, `.srt`, `.ass`, `.ttml`). Sniffs critical HTTP request headers (`User-Agent`, `Referer`, `Cookie`) and associates them with corresponding Tab IDs, updating extension badges.
  - **Native Messaging Gateway:** Manages persistent connection (`connectNative`) via `chrome.runtime.connectNative("com.play_in_mpv")`. Translates bidirectional messaging, relaying download progress updates (`download_progress`, `download_status`), media probe responses, and file manifest data.
  - **Message Router:** Listens to `chrome.runtime.onMessage` for events from the popup panel (e.g., `playInMpv`, `downloadStream`, `cancelDownload`, `fetchManifest`, `probeStream`, `getStreams`, `clearStreams`).

### `extension/popup.html`
- **Type:** HTML (Extension UI Layout)
- **Role:** Declares the structure and visual styling of the extension's dropdown container.
- **Key Components:**
  - Dual-tab navigation split between "Streams" (shows sniffed video streams) and "Downloads" (progress and status of current downloads).
  - Stream list rendering cards, including badges representing formats (`m3u8`, `mpd`, `mp4`), metadata tags (durations, resolutions), interactive controls (Play, DL, Copy JSON), and nested variant selections.
  - Download view with status indicators, progressive download bars, speed/ETA metrics, folder navigation button, and clear list buttons.

### `extension/popup.js`
- **Type:** JavaScript (UI Controller & Client Parsers)
- **Role:** Directs popup interface interactions, initiates manifest requests, and parses playlist payloads.
- **Key Implementations:**
  - **UI Bindings:** Maps HTML components, switches views between tabs, manages multi-state download entries, and alerts global execution errors.
  - **M3U8 Parser (`parseM3U8`):** Scans lines for master playlists (`#EXT-X-STREAM-INF`), extract nested bandwidths, frame rates, and sub-resolution variants. Dispatches sub-queries to read nested segment listings for duration calculations and live/VOD detection.
  - **MPEG-DASH Parser (`parseMPD`):** Decodes MPD XML files via `DOMParser`, evaluating MPD root properties, dynamically querying `Representation` elements for available video height resolutions, and processing ISO durations.
  - **Event Dispatching:** Handles click interactions by wrapping payload structures (URL, headers, tab configurations) and dispatching messages to background listeners.

---

## Host & Configuration Files

### `host/host_manifest.json`
- **Type:** JSON (Native Messaging Manifest)
- **Role:** Registers the native messaging host with the browser under the identifier `com.play_in_mpv`.
- **Key Metadata:** Defines standard input/output communication type (`stdio`), references the executable registry path, and scopes allowed origins to the matched Extension ID.

### `host/install.py`
- **Type:** Python (Cross-platform Installer)
- **Role:** Configures application paths and registers the manifest file with supported Web Browsers.
- **Key Implementations:**
  - **Dynamic Generation:** Prompts user for a 32-character extension ID to construct and write `host_manifest.json`.
  - **Windows Registry Setup:** Sets keys under `HKCU\Software\...\NativeMessagingHosts\com.play_in_mpv` pointing to the localized host manifest.
  - **Unix Deployment:** Copies generated manifests to OS-specific browser application support folders (Chrome, Chromium, Edge, Brave) in home subdirectories (`~/.config` or `~/Library`) and applies execute permissions (`chmod +x`).

### `host/play_in_mpv_host.bat`
- **Type:** Batch (Windows Launcher Shim)
- **Role:** Lightweight entrypoint proxy wrapper required by Windows Native Messaging constraints.
- **Key Action:** Forwards standard IO streaming, parameters, and invocation calls to `play_in_mpv_host.py`.

### `host/play_in_mpv_host.py`
- **Type:** Python (Native Messenger, Downloader & Player Coordinator)
- **Role:** Handles bidirectional standard IO JSON communication with the extension and manages local execution of MPV, yt-dlp, and ffprobe.
- **Key Implementations:**
  - **Chrome Native Protocol Parser (`read_message` / `send_message`):** Implements standard 4-byte length-prefixed struct packing (`@I`) for thread-safe stdio communication with browser background service worker.
  - **Asynchronous Downloader (`download` / `download_thread`):** Spawns dynamic concurrent `threading.Thread` runners executing `yt-dlp`. Features standard output monitoring with a regular expression matcher (`progress_regex`) to transmit live download speed, ETA, merge steps, and percentages back to the extension. Includes registry-level sub-process tree force-kills (`taskkill /F /T` on Windows or `process.terminate` on Unix) to intercept active worker pools.
  - **Media Probing (`probe`):** Runs detached `ffprobe` operations feeding stream URLs alongside request headers (`User-Agent`, `Referer`, `Cookie`) to resolve stream metadata resolutions without launching user windows.
  - **CORS Bypass Fetcher (`fetch`):** Performs local HTTP GET requests via `urllib.request` matching the client headers, relaying source playlist streams bypassing Chrome sandbox boundaries.
  - **Player Spawner (`play`):** Translates target options, header strings, and subtitle files (`--sub-files-append`) into safe command lists executed via unwindowed decoupled `subprocess.Popen` processes.

### `config.yaml`
- **Type:** YAML (User System Configurations)
- **Role:** Centralized customization file specifying binary execution paths, default network options, storage locations, and downloader optimization arguments.
- **Key Config Blocks:**
  - `mpv_path` & `ytdlp_path`: Resolves execution calls to external binaries.
  - `mpv_options`: Dictates media window seek methods, disk-caching properties (`--cache`), and RAM-based forward-demux allocation limits.
  - `download_dir`: User-defined save paths with relative path resolution support (`~`).
