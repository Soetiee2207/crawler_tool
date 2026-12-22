# Threads Studio

Công cụ sản xuất video dọc 9:16 cho TikTok với hai luồng nghiệp vụ tách biệt: **Threads → TikTok** (crawl bài & bình luận, AI dựng kịch bản, Duyệt nhanh, Pre-Export Timeline) và **Affiliate Studio** (nguồn sản phẩm, kho B-roll, kiểm tra claim, render), dùng chung một lõi render `core/` (VieNeu-TTS, Pillow card, FFmpeg + Auto Audio Ducking, NVENC/CPU).

---

## 1. Kiến trúc mã nguồn

```text
crawler_tool/
├── core/                  # Động cơ lõi độc lập nghiệp vụ (cards, catalog, media, renderer, sanitizer, spec, timeline, tts, validator, asset_crawlers)
├── pipelines/
│   ├── threads/           # Nghiệp vụ Threads (cách ly hoàn toàn Affiliate)
│   └── affiliate/         # Nghiệp vụ Affiliate (cách ly hoàn toàn Threads)
├── threads_crawler/       # Host shell & CLI entrypoint (cli.py, web.py, assets/app_icon.*)
├── frontend/              # Giao diện React 19 + TypeScript + Vite + Tailwind v4 + shadcn/ui
├── tests/                 # Unit tests & architecture isolation guard
├── launcher.pyw           # Launcher chạy ẩn cho Desktop shortcut (Windows)
└── start.bat              # Khởi động nhanh bằng Terminal
```

> **Quy tắc kiến trúc:** `core/` không import hay chứa tham chiếu nghiệp vụ tới `threads`/`affiliate`; hai pipeline `pipelines/threads` và `pipelines/affiliate` không import chéo nhau (được kiểm tra tự động bởi `tests/test_architecture_isolation.py`).

---

## 2. Yêu cầu hệ thống & Cài đặt (Windows)

Cần cài sẵn `uv`, `ffmpeg` (trong `PATH`), và `node`/`npm` (nếu chỉnh sửa hoặc build giao diện).

```powershell
# 1. Cài môi trường Python 3.12 và thư viện (.venv)
uv sync

# 2. Cài trình duyệt Chromium cho Playwright (dùng để crawl)
uv run playwright install chromium

# 3. Cài & build giao diện Frontend (bắt buộc sau khi clone hoặc sửa UI)
cd frontend
npm install
npm run build
cd ..
```

---

## 3. Khởi động nhanh hàng ngày

- **Desktop Shortcut (1-click ẩn cửa sổ CMD):** Chạy 1 lần `uv run threads-crawler install-shortcut` để tạo icon **Threads Studio** trên màn hình Desktop.
- **Cách 2:** Nháy đúp [start.bat](start.bat) ở thư mục gốc.
- **Cách 3 (Terminal):**
  ```powershell
  uv run threads-crawler web
  # Hoặc đổi cổng:
  uv run threads-crawler web --port 8080
  ```

---

## 4. Đăng nhập Threads lần đầu (khuyến nghị)

```powershell
uv run threads-crawler login
```

Đăng nhập bằng **tài khoản phụ** trong cửa sổ Chromium, sau đó quay lại terminal nhấn **Enter** để lưu phiên vào `.browser_profile/`.

---

## 5. Tài nguyên (`materials/`) & Danh mục AI (`assets_catalog.json`)

```text
materials/
├── background_videos/     # Video nền (.mp4/.mov/.mkv/.webm)
├── background_musics/     # Nhạc nền theo nhóm thư mục (<mood>/*.mp3/.m4a/...)
├── meme_video/            # Meme phông xanh/xanh dương (.mp4/.mov/.webm/.gif)
├── sfx/                   # Hiệu ứng âm thanh ngắn (.mp3/.wav/.m4a/.ogg)
└── assets_catalog.json    # Metadata chuẩn hóa cho AI Director
```

Quản lý và tải tài nguyên qua CLI (hoặc trực tiếp trong tab **Tài nguyên** trên Web):

```powershell
uv run threads-crawler catalog-init                 # Quét materials/ & cập nhật assets_catalog.json
uv run threads-crawler crawl-memes -n 20            # Tải meme từ memescreens.com (+ tự gắn context AI)
uv run threads-crawler crawl-sfx -n 30              # Tải SFX từ audibleatlas.com (+ tự gắn context AI)
uv run threads-crawler greenscreen -n 50            # Tải meme phông xanh từ greenscreenmemes.com
uv run threads-crawler memes -n 50                  # Tải meme từ vlipsy.com
uv run threads-crawler sfx -n 100                   # Tải SFX từ myinstants.com
```

---

## 6. Các lệnh CLI khác & Kiểm thử

```powershell
uv run threads-crawler search "sếp mình" "#congso" -n 30 -r 10 --min-likes 100
uv run threads-crawler sources -n 10
uv run threads-crawler export -o data/export.json
uv run threads-crawler mark-used <code> [<code> ...]
uv run threads-crawler install-shortcut             # Tạo shortcut Desktop Windows

# Chạy toàn bộ unit test & architecture isolation guard
uv run python -m unittest discover -s tests -v

# Typecheck & build frontend
cd frontend; npx tsc --noEmit; npm run build
```

---

## 7. Cấu hình (`config.json`) & Lỗi thường gặp

- Nhấn nút **Cài đặt** (bánh răng) trên Topbar để chỉnh Watermark, bộ mã hóa FFmpeg (`auto` / `nvenc` / `cpu`), Card theme mặc định, Auto Audio Ducking, Model AI (`agy`), và dọn cache cục bộ.
- **`Chưa build giao diện Frontend`:** chạy `cd frontend && npm run build` rồi tải lại trang.
- **Thiếu Chromium:** chạy `uv run playwright install chromium`.
- **Không xuất được video:** đảm bảo có ít nhất 1 video nền trong `materials/background_videos/`.
