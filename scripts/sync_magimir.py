import os
import re
import json
import requests

# URL Trang chủ MagiMir
MAGIMIR_OFFICIAL_URL = "https://www.magimir.com/vi-VN/download"
STATE_FILE = "scripts/latest_version.json"

def get_official_links():
    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    }
    print("🔍 Đang kiểm tra trang chủ MagiMir...")
    try:
        res = requests.get(MAGIMIR_OFFICIAL_URL, headers=headers, timeout=15)
        if res.status_code == 200:
            html = res.text
            
            # Tìm link tải bộ cài Windows & macOS
            win_matches = re.findall(r'https?://[^\s"]+?(?:win|windows)[^\s"]+?\.(?:exe|zip)', html, re.IGNORECASE)
            mac_matches = re.findall(r'https?://[^\s"]+?(?:mac|apple)[^\s"]+?\.(?:dmg|zip|pkg)', html, re.IGNORECASE)
            
            win_url = win_matches[0] if win_matches else ""
            mac_url = mac_matches[0] if mac_matches else ""
            
            return win_url, mac_url
    except Exception as e:
        print(f"❌ Lỗi khi gửi yêu cầu kiểm tra: {e}")
    return None, None

def load_state():
    if os.path.exists(STATE_FILE):
        with open(STATE_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return {"win_url": "", "mac_url": ""}

def save_state(state):
    os.makedirs(os.path.dirname(STATE_FILE), exist_ok=True)
    with open(STATE_FILE, "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False, indent=2)

def main():
    old_state = load_state()
    win_url, mac_url = get_official_links()
    
    has_update = False
    if win_url and win_url != old_state.get("win_url"):
        print(f"🎉 PHÁT HIỆN BẢN WINDOWS MỚI: {win_url}")
        old_state["win_url"] = win_url
        has_update = True
        
    if mac_url and mac_url != old_state.get("mac_url"):
        print(f"🎉 PHÁT HIỆN BẢN MACOS MỚI: {mac_url}")
        old_state["mac_url"] = mac_url
        has_update = True
        
    if has_update:
        save_state(old_state)
        print("✅ Đã ghi nhận phiên bản mới thành công!")
    else:
        print("😴 Chưa có bản cập nhật mới trên trang chủ MagiMir.")

if __name__ == "__main__":
    main()
