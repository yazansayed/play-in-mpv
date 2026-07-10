import os
import sys
import json
import platform
import stat

HOST_NAME = "com.play_in_mpv"
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))

def main():
    print("=========================================")
    print(" Play in MPV - Native Host Installer")
    print("=========================================\n")
    
    ext_id = input("Enter your Chrome Extension ID: ").strip()
    
    if not ext_id or len(ext_id) != 32:
        print("\n[!] Error: Invalid Extension ID.")
        print("    It should be exactly 32 characters long (e.g., aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa).")
        sys.exit(1)

    system = platform.system()
    
    # 1. Determine executable path and fix permissions for Unix
    if system == "Windows":
        exec_path = os.path.join(SCRIPT_DIR, "play_in_mpv_host.bat")
    else:
        exec_path = os.path.join(SCRIPT_DIR, "play_in_mpv_host.py")
        # Make the python script executable natively on Mac/Linux
        st = os.stat(exec_path)
        os.chmod(exec_path, st.st_mode | stat.S_IEXEC)

    # 2. Build the Manifest JSON payload
    manifest = {
        "name": HOST_NAME,
        "description": "Native Host for Play in MPV Extension",
        "path": exec_path,
        "type": "stdio",
        "allowed_origins": [
            f"chrome-extension://{ext_id}/"
        ]
    }

    # 3. Install based on Operating System
    if system == "Windows":
        # On Windows, we write the manifest to the host folder, then point the registry to it
        manifest_path = os.path.join(SCRIPT_DIR, "host_manifest.json")
        with open(manifest_path, "w") as f:
            json.dump(manifest, f, indent=2)
            
        import winreg
        registry_keys = [
            rf"Software\Google\Chrome\NativeMessagingHosts\{HOST_NAME}",
            rf"Software\Microsoft\Edge\NativeMessagingHosts\{HOST_NAME}",
            rf"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\{HOST_NAME}"
        ]
        
        for key_path in registry_keys:
            try:
                winreg.CreateKey(winreg.HKEY_CURRENT_USER, key_path)
                key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, key_path, 0, winreg.KEY_WRITE)
                winreg.SetValueEx(key, "", 0, winreg.REG_SZ, manifest_path)
                winreg.CloseKey(key)
                print(f"[+] Successfully added Registry Key for: {key_path.split(chr(92))[1]}")
            except Exception as e:
                print(f"[-] Failed to add Registry key: {e}")
                
    else:
        # On Mac/Linux, we copy the manifest into specific browser application config folders
        if system == "Darwin":
            base_paths = [
                "~/Library/Application Support/Google/Chrome/NativeMessagingHosts",
                "~/Library/Application Support/Chromium/NativeMessagingHosts",
                "~/Library/Application Support/Microsoft Edge/NativeMessagingHosts",
                "~/Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts"
            ]
        else: # Linux
            base_paths = [
                "~/.config/google-chrome/NativeMessagingHosts",
                "~/.config/chromium/NativeMessagingHosts",
                "~/.config/microsoft-edge/NativeMessagingHosts",
                "~/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts"
            ]
            
        installed_any = False
        for base in base_paths:
            full_dir = os.path.expanduser(base)
            # Only install into browsers that are actually installed on the system
            if os.path.exists(os.path.dirname(full_dir)):
                os.makedirs(full_dir, exist_ok=True)
                manifest_path = os.path.join(full_dir, f"{HOST_NAME}.json")
                with open(manifest_path, "w") as f:
                    json.dump(manifest, f, indent=2)
                print(f"[+] Successfully installed manifest to: {manifest_path}")
                installed_any = True
                
        if not installed_any:
            print("[-] Could not find any supported browser directories. You may need to manually install the manifest.")

    print("\n[OK] Installation Complete! You can now use the extension.")
    input("Press Enter to exit...")

if __name__ == "__main__":
    main()
