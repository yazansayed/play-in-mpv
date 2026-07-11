#!/usr/bin/env python3
import sys
import struct
import json
import subprocess
import os
import urllib.request
import urllib.error
import re
import tempfile
import yaml
import threading
import collections
import glob
import shutil

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
CONFIG_PATH = os.path.join(SCRIPT_DIR, "..", "config.yaml")

def load_config():
    default_config = {
        "mpv_path": "mpv",
        "mpv_options": [
            "--hr-seek=no", "--cache=yes", "--force-seekable=yes",
            "--demuxer-max-bytes=10MiB", "--demuxer-max-back-bytes=30MiB"
        ],
        "ytdlp_path": "yt-dlp",
        "download_dir": "~/Downloads",
        "ytdlp_options": ["--concurrent-fragments", "4"]
    }
    try:
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            user_config = yaml.safe_load(f)
            if user_config:
                default_config.update(user_config)
    except Exception:
        pass # Fallback to defaults if file is missing or malformed
        
    # Resolve '~' to the actual user home directory
    default_config["download_dir"] = os.path.expanduser(default_config.get("download_dir", "~/Downloads"))
    return default_config

CONFIG = load_config()

send_lock = threading.Lock()
active_downloads = {}

def cleanup_and_exit():
    for dl_id, process in list(active_downloads.items()):
        try:
            if os.name == 'nt':
                subprocess.run(['taskkill', '/F', '/T', '/PID', str(process.pid)], creationflags=0x08000000)
            else:
                process.terminate()
        except: pass
    sys.exit(0)

def read_message():
    """Reads a message formatted with Chrome's Native Messaging protocol."""
    # Read the message length (first 4 bytes)
    raw_length = sys.stdin.buffer.read(4)
    if len(raw_length) == 0:
        cleanup_and_exit()
    message_length = struct.unpack('@I', raw_length)[0]
    
    # Read the JSON payload
    message = sys.stdin.buffer.read(message_length).decode('utf-8')
    return json.loads(message)

def send_message(message):
    """Sends a message back to Chrome using the Native Messaging protocol."""
    encoded_content = json.dumps(message).encode('utf-8')
    with send_lock:
        sys.stdout.buffer.write(struct.pack('@I', len(encoded_content)))
        sys.stdout.buffer.write(encoded_content)
        sys.stdout.buffer.flush()

def download_thread(msg):
    download_id = msg.get('downloadId')
    url = msg.get('url')
    title = msg.get('title', 'Video')
    ua = msg.get('userAgent', '')
    ref = msg.get('referer', '')
    cookie = msg.get('cookie', '')

    try:
        safe_title = re.sub(r'[\\/*?:"<>|\n\r\t]', '_', title).strip() or 'Video'

        ytdlp_cmd = [CONFIG["ytdlp_path"]]
        if ua: ytdlp_cmd.extend(['--add-header', f'User-Agent:{ua}'])
        if ref: ytdlp_cmd.extend(['--add-header', f'Referer:{ref}'])
        if cookie: ytdlp_cmd.extend(['--add-header', f'Cookie:{cookie}'])

        ytdlp_cmd.extend(['-P', CONFIG["download_dir"]])
        
        # Use the purely ASCII download_id as the filename to bypass yt-dlp's 
        # concurrent-fragments Unicode encoding bug on Windows.
        ytdlp_cmd.extend(['-o', f'{download_id}.%(ext)s'])
        
        options = CONFIG["ytdlp_options"].copy()
        if msg.get('safeMode'):
            # Strip concurrent fragments for encrypted HLS streams to prevent Windows file-locking crashes
            new_options = []
            skip_next = False
            for opt in options:
                if skip_next:
                    skip_next = False
                    continue
                if opt in ['--concurrent-fragments', '-N']:
                    skip_next = True
                    continue
                if opt.startswith('--concurrent-fragments='):
                    continue
                new_options.append(opt)
            options = new_options
            
        ytdlp_cmd.extend(options)
        
        if msg.get('force_restart'):
            ytdlp_cmd.append('--no-continue')

        # Force machine-readable, uncolored terminal output
        ytdlp_cmd.extend(['--newline', '--no-colors'])
        ytdlp_cmd.append(url)

        send_message({"action": "download_status", "downloadId": download_id, "status": "starting"})

        CREATE_NO_WINDOW = 0x08000000 if os.name == 'nt' else 0
        process = subprocess.Popen(
            ytdlp_cmd,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
            creationflags=CREATE_NO_WINDOW
        )
        active_downloads[download_id] = process

        # Regex to parse line e.g., "[download]  15.0% of ~20.00MiB at  2.00MiB/s ETA 00:05"
        progress_regex = re.compile(r'\[download\]\s+([\d\.]+)%\s+of\s+~?\s*([\d\w\.]+)\s+at\s+([\d\w\.\/]+)\s+ETA\s+([\d:]+)')
        
        error_log = collections.deque(maxlen=5)

        for line in process.stdout:
            line = line.strip()
            if not line: continue
            error_log.append(line)
            
            m = progress_regex.search(line)
            if m:
                send_message({
                    "action": "download_progress",
                    "downloadId": download_id,
                    "percent": float(m.group(1)),
                    "size": m.group(2),
                    "speed": m.group(3),
                    "eta": m.group(4)
                })
            elif "[Merger]" in line:
                send_message({"action": "download_status", "downloadId": download_id, "status": "merging"})

        process.wait()
        
        was_active = download_id in active_downloads
        if was_active:
            del active_downloads[download_id]
            
        if process.returncode == 0:
            # Rename the UUID file back to the user's requested title
            download_dir = CONFIG["download_dir"]
            # Find the successfully downloaded file (ignoring .part/.ytdl if any leftover)
            downloaded_files = [f for f in glob.glob(os.path.join(download_dir, f"{download_id}.*")) if not f.endswith('.part') and not f.endswith('.ytdl')]
            
            if downloaded_files:
                original_path = downloaded_files[0]
                ext = os.path.splitext(original_path)[1]
                final_name = f"{safe_title}{ext}"
                final_path = os.path.join(download_dir, final_name)
                
                # Avoid overwriting existing files with the exact same name
                counter = 1
                while os.path.exists(final_path):
                    final_name = f"{safe_title} ({counter}){ext}"
                    final_path = os.path.join(download_dir, final_name)
                    counter += 1
                    
                try:
                    shutil.move(original_path, final_path)
                except Exception as e:
                    print(f"Failed to rename file: {e}") # Failsafe, leaves it as UUID
            
            send_message({"action": "download_status", "downloadId": download_id, "status": "completed"})
        elif process.returncode != 0 and not was_active:
            # Process was cancelled by the user
            pass
        else:
            last_err = error_log[-1] if error_log else "Unknown error"
            send_message({"action": "download_status", "downloadId": download_id, "status": "error", "error": last_err})
            
    except Exception as e:
        if download_id in active_downloads:
            del active_downloads[download_id]
        send_message({"action": "download_status", "downloadId": download_id, "status": "error", "error": str(e)})

def main():
    while True:
        try:
            msg = read_message()
            action = msg.get('action', 'play')
            url = msg.get('url')
            
            if not url and action not in ['cancel_download', 'open_folder', 'nuke']:
                send_message({"status": "error", "message": "No URL provided"})
                continue

            ua = msg.get('userAgent', '')
            ref = msg.get('referer', '')
            cookie = msg.get('cookie', '')
            title = msg.get('title', 'Video')

            if action == 'fetch':
                try:
                    headers = {}
                    if ua: headers['User-Agent'] = ua
                    if ref: headers['Referer'] = ref
                    if cookie: headers['Cookie'] = cookie
                    
                    req = urllib.request.Request(url, headers=headers)
                    with urllib.request.urlopen(req) as response:
                        text = response.read().decode('utf-8')
                        send_message({"status": "success", "text": text})
                except Exception as e:
                    send_message({"status": "error", "message": f"Python fetch failed: {str(e)}"})
                continue

            if action == 'probe':
                try:
                    cmd = [
                        "ffprobe", 
                        "-v", "error", 
                        "-select_streams", "v:0", 
                        "-show_entries", "stream=width,height", 
                        "-of", "csv=s=x:p=0"
                    ]
                    
                    header_str = ""
                    if ref: header_str += f"Referer: {ref}\r\n"
                    if ua: header_str += f"User-Agent: {ua}\r\n"
                    if cookie: header_str += f"Cookie: {cookie}\r\n"
                    
                    if header_str:
                        cmd.extend(["-headers", header_str])
                        
                    cmd.append(url)
                    
                    CREATE_NO_WINDOW = 0x08000000 if os.name == 'nt' else 0
                    result = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=10, creationflags=CREATE_NO_WINDOW)
                    
                    # ffprobe might output multiple lines, grab the first valid one
                    resolution = ""
                    for line in result.stdout.strip().split('\n'):
                        if re.match(r'^\d+x\d+$', line.strip()):
                            resolution = line.strip()
                            break
                    
                    send_message({"status": "success", "resolution": resolution})
                except Exception as e:
                    send_message({"status": "error", "message": str(e)})
                continue

            if action == 'nuke':
                try:
                    if os.name == 'nt':
                        subprocess.run(['taskkill', '/F', '/IM', 'yt-dlp.exe', '/T'], creationflags=0x08000000, capture_output=True)
                        current_pid = os.getpid()
                        kill_cmd = f'wmic process where "name=\'python.exe\' and commandline like \'%play_in_mpv_host.py%\' and processid != {current_pid}" call terminate'
                        subprocess.run(kill_cmd, shell=True, creationflags=0x08000000, capture_output=True)
                    else:
                        subprocess.run(['killall', '-9', 'yt-dlp'], capture_output=True)
                    active_downloads.clear()
                    send_message({"status": "success", "action": "nuke", "message": "Nuked all background processes."})
                except Exception as e:
                    send_message({"status": "error", "message": f"Nuke failed: {str(e)}"})
                continue

            if action == 'cancel_download':
                download_id = msg.get('downloadId')
                if download_id in active_downloads:
                    try:
                        process = active_downloads.pop(download_id)
                        # Force Kill Process Tree on Windows to ensure child ffmpeg/aria2c threads die too
                        if os.name == 'nt':
                            subprocess.run(['taskkill', '/F', '/T', '/PID', str(process.pid)], creationflags=0x08000000)
                        else:
                            process.terminate()
                    except Exception as e:
                        send_message({"status": "error", "message": f"Failed to cancel: {str(e)}"})
                
                # Always tell the UI it's cancelled to unstick it, even if process already died
                send_message({"action": "download_status", "downloadId": download_id, "status": "cancelled"})
                continue

            if action == 'open_folder':
                try:
                    download_dir = CONFIG["download_dir"]
                    if os.name == 'nt':
                        os.startfile(download_dir)
                    elif sys.platform == 'darwin':
                        subprocess.Popen(['open', download_dir])
                    else:
                        subprocess.Popen(['xdg-open', download_dir])
                    send_message({"status": "success", "action": "open_folder"})
                except Exception as e:
                    send_message({"status": "error", "message": str(e)})
                continue

            if action == 'download':
                download_id = msg.get('downloadId')
                if not download_id:
                    import uuid
                    download_id = str(uuid.uuid4())
                    msg['downloadId'] = download_id
                
                # Spawn a background thread so we can keep reading messages
                threading.Thread(target=download_thread, args=(msg,), daemon=True).start()
                continue

            # Build command list safely without a shell to prevent injection
            cmd = [CONFIG["mpv_path"], url]
            
            if title and title != 'Video':
                cmd.append(f"--force-media-title={title}")

            # MPV allows multiple --http-header-fields-append commands 
            if ua:
                cmd.append(f"--http-header-fields-append=User-Agent: {ua}")
            if ref:
                cmd.append(f"--http-header-fields-append=Referer: {ref}")
            if cookie:
                cmd.append(f"--http-header-fields-append=Cookie: {cookie}")

            subs = msg.get('subs', [])
            for sub_url in subs:
                cmd.append(f"--sub-files-append={sub_url}")

            # Inject user-defined MPV options (caching, networking, UI preferences)
            cmd.extend(CONFIG["mpv_options"])

            # Launch MPV detached, without showing the brief cmd black window
            CREATE_NO_WINDOW = 0x08000000 if os.name == 'nt' else 0
            subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=CREATE_NO_WINDOW)
            
            # Inform extension it worked
            send_message({"status": "success", "message": "MPV launched successfully"})
            
        except Exception as e:
            send_message({"status": "error", "message": str(e)})

if __name__ == '__main__':
    main()
