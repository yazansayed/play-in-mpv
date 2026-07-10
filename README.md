# Play in MPV

A powerful Google Chrome extension (and Native Host) that detects video streams on web pages and instantly plays them in the [MPV video player](https://mpv.io/) or downloads them via [yt-dlp](https://github.com/yt-dlp/yt-dlp). 

Stop suffering through laggy, heavy web players, buffering issues, and restrictive ad-blocker wars. Send the stream directly to MPV for buttery-smooth performance or download it straight to your disk.

## ✨ Features
- **Auto-Detection:** Automatically intercepts network requests to identify `.m3u8`, `.mpd`, and direct `.mp4` video streams.
- **Integrated Downloader:** Seamlessly download detected streams using `yt-dlp` with live progress bars, speed, and ETA right in the extension popup.
- **Subtitles Integration:** Captures `.vtt`, `.srt`, and `.ass` subtitles loaded by the webpage and automatically injects them into MPV.
- **M3U8 Variant Parsing:** For multi-quality master playlists, view and select specific resolutions directly from the extension popup.
- **Security/CORS Bypass:** Safely captures and passes your specific `Cookie`, `User-Agent`, and `Referer` to MPV so it can stream authenticated/protected videos without 403 Forbidden errors.
- **View Raw Manifests:** Inspect the raw text of HLS/DASH manifest files straight from the extension UI.
- **Cross-Browser:** Installs effortlessly into Google Chrome, Microsoft Edge, Brave, and Chromium.
- **Cross-Platform:** The Python-based Native Messaging Host supports Windows, macOS, and Linux.

---

## 📋 Prerequisites
1. **[MPV Player](https://mpv.io/installation/):** Installed on your system.
2. **[Python 3](https://www.python.org/downloads/):** Required to handle the Chrome Native Messaging protocol securely.
3. **[yt-dlp](https://github.com/yt-dlp/yt-dlp):** (Optional but recommended) Required if you want to use the downloading features.

---

## 🚀 Installation Guide

Because this extension interacts with local executable files (MPV), it uses Chrome Native Messaging and must be installed manually.

### Step 1: Load the Chrome Extension
1. Download or `git clone` this repository to a permanent location on your computer.
2. Open your Chromium-based browser and navigate to the extensions page (e.g., `chrome://extensions/`).
3. Turn on **Developer mode** (usually a toggle in the top right).
4. Click **Load unpacked** and select the `extension` folder from this repository.
5. Note down the **Extension ID** generated for "Play in MPV" (a 32-character string of letters like `abcdefghijklmnopqrstuvwxyz`).

### Step 2: Install the Native Host
1. Open a terminal in the root folder of this repository.
2. Install the required Python dependencies by running: `pip install -r requirements.txt`.
3. Navigate to the `host` folder.
4. Run the `install.py` script:
   * **Windows:** Double-click `install.py` or run `python install.py`.
   * **Mac/Linux:** Open a terminal and run `python3 install.py`.
5. When prompted, paste the **Extension ID** you copied from Step 1.
6. The script will automatically configure your browser and operating system to bridge the extension to MPV!

---

## ⚙️ Configuration

You can easily tweak the extension's behavior by editing the `config.yaml` file located in the root directory.

**1. Executable Paths**
If `mpv` or `yt-dlp` are not in your system's PATH variable, you must provide the absolute paths:
```yaml
# Windows Example
mpv_path: "C:\\Program Files\\mpv\\mpv.exe"
ytdlp_path: "C:\\yt-dlp\\yt-dlp.exe"

# Mac/Linux Example
mpv_path: "/usr/bin/mpv"
ytdlp_path: "/usr/local/bin/yt-dlp"
```

**2. Player & Download Options**
By default, `config.yaml` ships with optimal HLS/DASH streaming arguments and download locations:
```yaml
download_dir: "~/Downloads"

mpv_options:
  - "--hr-seek=no" 
  - "--cache=yes" 
  - "--force-seekable=yes"
  - "--demuxer-max-bytes=10MiB"

ytdlp_options:
  - "--concurrent-fragments"
  - "4"
```
*Note: If you modify `config.yaml`, you don't need to restart your browser or reload the extension. The changes apply immediately on the next action!*

---

## 🛠️ Troubleshooting
* **I clicked play/download, but nothing happened:** Check that the paths inside `config.yaml` are correct. If they are, verify that you entered the correct Extension ID when running `install.py` and that you installed the requirements via `pip install -r requirements.txt`.
* **Streams disappear from the list:** Make sure you didn't navigate away from the page or hard-refresh it, which clears the captured stream list.

---
## License
MIT License
