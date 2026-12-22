# Báo Cáo Kỹ Thuật: Threads Studio (`crawler_tool`)

> Báo cáo được tổng hợp trực tiếp từ cấu trúc thư mục, file cấu hình và mã nguồn thực tế trong workspace (`D:\Projects_code\Personal\crawler_tool`). Mọi giá trị cá nhân/cấu hình nhạy cảm đã được che (`[REDACTED]`).

---

## 1. Tổng quan & Tech Stack

- **Mục đích:** Công cụ sản xuất video dọc **9:16** cho TikTok với 2 luồng nghiệp vụ tách biệt dùng chung một lõi render `core/`:
  1. **Threads → TikTok:** Crawl bài viết & bình luận từ Threads, AI dựng kịch bản, duyệt nhanh, chỉnh sửa trên Pre-Export Timeline và render video.
  2. **Affiliate Studio:** Nhập nguồn sản phẩm, quản lý kho B-roll, kiểm tra claim nhạy cảm, và render video affiliate.
- **Ngôn ngữ & Kiến trúc:**
  - **Backend:** Python `>=3.12,<3.13` (quản lý bằng `uv`, build bằng `hatchling`).
  - **Giao diện:** **Web App cục bộ** (chạy tại `http://127.0.0.1:8000` qua FastAPI + Uvicorn) + **CLI** (`threads-crawler`) + Desktop launcher (`launcher.pyw`, `start.bat` trên Windows).
  - **Frontend:** React 19, TypeScript 5.7, Vite, Tailwind CSS v4, Radix UI / shadcn/ui, `lucide-react`, `sonner`.
- **Thư viện cốt lõi (theo `pyproject.toml`, `requirements-affiliate.txt`, `frontend/package.json`):**
  - **Crawl & HTTP:** `playwright>=1.48` (Chromium), `httpx>=0.27`, `yt-dlp>=2025.1.15` (tùy chọn cho Affiliate).
  - **Backend Web:** `fastapi>=0.115`, `uvicorn>=0.32`, Pydantic (qua FastAPI).
  - **TTS (Giọng đọc tiếng Việt):** `vieneu` (VieNeu-TTS từ GitHub), `onnxruntime>=1.24,<1.25` (CPU), `huggingface_hub<2`, `soundfile>=0.12`, `numpy>=1.26`.
  - **Xử lý hình ảnh & video:** `pillow>=11.0` (vẽ card/overlay), `ffmpeg` (cài trong hệ thống `PATH`, hỗ trợ `h264_nvenc` / `libx264`).
  - **AI:** Không dùng SDK OpenAI/Gemini trực tiếp — gọi CLI cục bộ `agy` (Antigravity CLI) qua `subprocess.run` với `--output-format json --json-schema`.

---

## 2. Cấu trúc thư mục chính

```text
crawler_tool/
├── core/                         # Động cơ lõi độc lập nghiệp vụ
│   ├── ai_runner.py              # Gọi `agy` CLI để trả về structured JSON theo Pydantic schema
│   ├── cards.py                  # Dựng ảnh card bình luận/bài viết bằng Pillow
│   ├── catalog.py                # Quản lý & quét danh mục tài nguyên (`assets_catalog.json`)
│   ├── cleanup.py                # Dọn dẹp cache tạm và thống kê dung lượng
│   ├── config.py                 # Đọc/ghi cấu hình cục bộ (`config.json`)
│   ├── image_sheet.py            # Ghép sheet ảnh
│   ├── jobs.py                   # JobManager chạy nền theo hàng đợi tuần tự (thread)
│   ├── media.py                  # Quản lý `materials/`, probe media (ffprobe), tạo thumbnail, chuẩn hóa nhạc
│   ├── renderer.py               # FFmpeg 9:16 video & 3-bus audio mastering renderer (NVENC/CPU)
│   ├── sanitizer.py              # Làm sạch dữ liệu đầu vào
│   ├── spec.py                   # Định nghĩa `RenderSpec v1.0` (background, segments, memes, sfx, music...)
│   ├── timeline.py               # Tính toán tọa độ, thời lượng, xếp lớp card/meme/text/watermark
│   ├── tts.py                    # VieNeu-TTS (ONNX CPU), chuẩn hóa teencode tiếng Việt & cache WAV
│   ├── validator.py              # Preflight check trước khi render
│   ├── assets/fonts/             # Font `NotoSans-Regular.ttf`, `NotoSans-Bold.ttf`
│   └── asset_crawlers/           # Crawler tài nguyên meme/SFX: memescreens, audibleatlas, greenscreen, vlipsy, myinstants, ai_tagger
├── pipelines/
│   ├── threads/                  # Nghiệp vụ Threads (cách ly hoàn toàn với Affiliate)
│   │   ├── crawler.py            # Crawl Threads bằng Playwright với profile `.browser_profile/`
│   │   ├── director.py           # AI Director dựng kịch bản TikTok từ bài & reply
│   │   ├── extract.py            # Trích xuất dữ liệu bài viết/reply
│   │   ├── keywords.py           # Quản lý từ khóa crawl
│   │   ├── paths.py              # Đường dẫn dữ liệu Threads
│   │   ├── pipeline.py           # Điều phối luồng Threads
│   │   ├── quality.py            # Lọc chất lượng bài viết/reply
│   │   ├── router.py             # FastAPI router cho Threads
│   │   ├── script_builder.py     # Xây dựng kịch bản
│   │   ├── spec_adapter.py       # Chuyển đổi kịch bản sang `RenderSpec`
│   │   └── storage.py            # SQLite store (`data/threads.db`)
│   └── affiliate/                # Nghiệp vụ Affiliate (cách ly hoàn toàn với Threads)
│       ├── cli.py                # CLI riêng cho Affiliate
│       ├── paths.py              # Đường dẫn workspace (`workspace/affiliate/`)
│       ├── router.py             # FastAPI router cho Affiliate
│       ├── store.py              # SQLite store (`workspace/affiliate/affiliate.db`)
│       ├── ingest/               # Parser & ẩn danh hóa PII (`sanitizer_pii.py`)
│       ├── media_vault/          # Tải B-roll, manifest, state machine, broll_builder, dm_template
│       ├── fusion_director/      # AI Director cho affiliate + `claim_checker.py` & `risky_claims.json`
│       └── review/               # Xây dựng `RenderSpec` cho affiliate (`build_spec.py`)
├── threads_crawler/              # Host shell & CLI entrypoint
│   ├── web.py                    # Khởi tạo FastAPI, mount static frontend, shared API & 2 router
│   ├── cli.py                    # CLI commands (`web`, `login`, `search`, `sources`, `catalog-init`, `crawl-memes`, ...)
│   ├── __main__.py               # Python module entrypoint
│   └── assets/                   # Icon ứng dụng
├── frontend/                     # Giao diện Web (React 19 + Vite + Tailwind v4)
│   └── src/
│       ├── App.tsx               # Shell chính của ứng dụng
│       ├── pages/                # `CrawlPage`, `LibraryPage`, `VideosPage`, `AssetsCatalogPage`, `affiliate/`, `editor/`, `review/`
│       ├── components/           # `layout/`, `shared/`, `ui/` (shadcn/ui)
│       ├── hooks/                # `useDebouncedCallback`, `useUndoStack`
│       └── lib/                  # API client, timeline helpers, utils
├── tests/                        # Unit tests & `test_architecture_isolation.py`
├── materials/                    # Tài nguyên tĩnh (background_videos, background_musics, meme_video, sfx, assets_catalog.json)
├── data/                         # Dữ liệu Threads (`threads.db`, `media/avatars/`, `videos/`)
├── workspace/affiliate/          # Dữ liệu Affiliate (`affiliate.db`, `products/`)
├── .browser_profile/             # Phiên đăng nhập Chromium cho Playwright (dùng để crawl Threads)
├── .cache/                       # Cache TTS WAV, schemas JSON, preview MP4, render tạm
├── config.json                   # Cấu hình runtime của app
├── launcher.pyw                  # Launcher chạy ẩn cho shortcut Windows
└── start.bat                     # Script khởi chạy nhanh trên Windows
```

---

## 3. Luồng hoạt động chi tiết (End-to-End Pipeline)

### Đầu vào (Input)
- **Luồng Threads:** Từ khóa/hashtag tìm kiếm hoặc nguồn bài viết crawl trực tiếp từ Threads (qua Playwright + `.browser_profile/`). Hỗ trợ lọc theo `min_likes`, số lượng bài/reply.
- **Luồng Affiliate:** Dữ liệu sản phẩm (qua `ingest/parser.py`), video/ảnh B-roll tự quay upload qua API hoặc tải về (hỗ trợ `yt-dlp` tùy chọn).
- **Tài nguyên dùng chung (`materials/`):** Video nền, nhạc nền (theo thư mục mood), meme video phông xanh/xanh dương, hiệu ứng âm thanh (SFX). Có thể upload trực tiếp qua Web UI hoặc crawl bằng CLI (`memescreens`, `audibleatlas`, `greenscreen`, `vlipsy`, `myinstants`).

### Xử lý nội dung & Giọng đọc (TTS)
- **AI Director (`core/ai_runner.py`):** Gọi `agy` CLI cục bộ với `--json-schema` (Pydantic model đã flatten `$defs/$ref`) để sinh kịch bản cấu trúc JSON.
  - Threads: `pipelines/threads/director.py` dựng kịch bản, chọn meme/SFX/nhạc từ catalog.
  - Affiliate: `pipelines/affiliate/fusion_director/director.py` + `claim_checker.py` kiểm tra từ ngữ rủi ro dựa trên `risky_claims.json`.
- **Giọng đọc TTS (`core/tts.py`):** Dùng **VieNeu-TTS** (ONNX trên CPU, mặc định `precision="fp32"`, giọng mặc định `"Hải Đăng"`).
  - Trước khi đọc: `normalize_for_speech()` tự động xóa URL, emoji, ký hiệu markdown, và mở rộng teencode/viết tắt tiếng Việt (`ko` → `không`, `dc` → `được`, `mn` → `mọi người`, `ny` → `người yêu`, ...).
  - Kết quả được cache dưới dạng `.wav` trong `.cache/tts/` theo hash SHA-1 của `precision|voice|text`.
- **Phụ đề / Card:** Không dùng Whisper tách phụ đề; thay vào đó `core/cards.py` vẽ trực tiếp các card nội dung/bình luận bằng Pillow với font `NotoSans`.

### Xử lý & Render Video (`core/renderer.py`)
- **Định dạng đầu ra:** Video dọc **9:16** (`scale`/`crop` giữ tỷ lệ, `setsar=1`), chế độ Preview thu nhỏ còn `540x960` (`fast_bilinear`), AAC audio `48kHz` (`128k` preview / `192k` bản xuất), `-movflags +faststart`.
- **Xử lý hình ảnh:**
  - Nền hỗ trợ 2 chế độ: `random_loop` (chọn ngẫu nhiên điểm bắt đầu nếu video nền dài hơn, hoặc `-stream_loop -1`) và `clip_sequence` (nối nhiều đoạn clip cắt theo `start`/`end`).
  - Chèn card Pillow, meme video (tự động `chromakey` xanh lá/xanh dương + `despill`), text overlay, và watermark ở vị trí `WATERMARK_Y`.
- **Xử lý âm thanh (3-bus Audio Mastering):**
  - Voice (`atempo=spec.speed`, `loudnorm=I=-14:TP=-1.5:LRA=7`).
  - Meme/SFX (`loudnorm=I=-17` hoặc `-22` cho transition, fade out, tự động tắt tiếng meme khi trùng TTS nếu bật `mute_meme_audio_during_tts`).
  - **Auto Audio Ducking:** Dùng `sidechaincompress` để tự động nén nhỏ SFX/meme khi có giọng đọc và nén nhỏ nhạc nền (`bgm`) khi có giọng/SFX, sau đó qua `alimiter=limit=0.92`.
- **Tăng tốc phần cứng:** Tự động phát hiện `h264_nvenc` (GPU NVIDIA) qua `nvenc_available()`; nếu cấu hình `auto` và NVENC lỗi thì tự fallback sang `libx264` (CPU).
- **Chống trùng lặp / lách bản quyền:** Không có module riêng cho việc lật khung hình, đổi hash hay xóa metadata; chỉ có chọn điểm bắt đầu ngẫu nhiên cho video nền (`random_loop`) và chỉnh tốc độ giọng đọc (`spec.speed`).

### Đầu ra & Đăng tải lên TikTok (Upload)
- **Hiện trạng thực tế trong code:** **KHÔNG có tính năng tự động đăng tải lên TikTok** (không dùng TikTok API, Playwright/Selenium upload, proxy hay quản lý cookie TikTok).
- Trong SQLite của Threads (`pipelines/threads/storage.py`) có cột `publish_at` dùng để lưu thông tin lịch dự kiến, nhưng việc upload lên TikTok hiện do người dùng tự thực hiện thủ công từ file video xuất ra trong `data/videos/` hoặc `workspace/affiliate/`.

---

## 4. Các API bên thứ 3 & Biến môi trường

- **Dịch vụ / CLI bên ngoài tool gọi:**
  - **`agy` CLI (Antigravity CLI):** Gọi cục bộ để chạy AI Director và AI Tagger.
  - **Hugging Face Hub:** Tải model/weights cho VieNeu-TTS (qua `huggingface_hub<2`).
  - **Threads (Meta):** Crawl bài viết & reply qua Playwright (`.browser_profile/`).
  - **Trang nguồn tài nguyên meme/SFX:** `memescreens.com`, `audibleatlas.com`, `greenscreenmemes.com`, `vlipsy.com`, `myinstants.com`.
  - **yt-dlp (tùy chọn):** Hỗ trợ tải video B-roll trong module Affiliate.
- **Cấu hình cục bộ (`config.json` — KHÔNG dùng file `.env`):**
  - `watermark_text`: `[REDACTED]` (chuỗi watermark hiển thị trên video)
  - `encoder`: `"auto" | "nvenc" | "cpu"`
  - `ai_model`: tên model AI truyền cho `agy` CLI
  - `ai_effort`: `"low" | "medium" | "high"`
  - `ai_timeout`: timeout (giây) khi gọi `agy` CLI
  - `default_theme`: `"light" | "dark"`
  - `auto_ducking`: `true | false`

---

## 5. Quản lý dữ liệu & Đa luồng

- **Lưu trữ dữ liệu:**
  - **SQLite:**
    - `data/threads.db` (dữ liệu bài viết, reply, kịch bản, video, trường `publish_at` của Threads).
    - `workspace/affiliate/affiliate.db` (dữ liệu sản phẩm, trạng thái B-roll của Affiliate).
  - **JSON & File hệ thống:** `config.json`, `materials/assets_catalog.json`, cache WAV/MP4/JSON trong `.cache/`.
  - **Phiên trình duyệt:** `.browser_profile/` lưu cookie/session đăng nhập Threads.
- **Hàng đợi & Đa luồng (`core/jobs.py`):**
  - Sử dụng `JobManager` với các `JobQueue` chạy trên **luồng nền (daemon thread)** riêng, mỗi hàng đợi xử lý tuần tự 1 job/lần:
    - `crawl`
    - `render`
    - `assets`
  - Hỗ trợ theo dõi tiến độ (`0.0` → `1.0`), log, và yêu cầu hủy tác vụ (`cancel_requested`).
  - Trong `core/tts.py`, model VieNeu-TTS được bảo vệ bởi `threading.RLock()` (chỉ suy luận 1 luồng tại một thời điểm).
  - Không có quản lý đa tài khoản TikTok hay chạy đa worker render song song.

---

## 6. Tình trạng hiện tại & Hạn chế

- **Thiếu tự động đăng TikTok:** Chưa có code upload tự động, proxy rotation, hay quản lý nhiều tài khoản TikTok.
- **Phụ thuộc `agy` CLI cục bộ:** `core/ai_runner.py` yêu cầu máy phải cài sẵn `agy` trong `PATH`; khi có file đính kèm (`attach_files`) phải truyền cờ `--dangerously-skip-permissions`.
- **Ràng buộc phiên bản thư viện chặt:** `onnxruntime>=1.24,<1.25` và `huggingface_hub<2` được ghim cứng do lỗi tương thích external data/symlink trên Windows; cần `msvc-runtime` trên Windows.
- **Điểm nghẽn hiệu năng:**
  - TTS chạy trên **CPU (ONNX)** và khóa bằng `_lock` nên chỉ render TTS tuần tự.
  - Mỗi `JobQueue` (`render`, `crawl`, `assets`) chỉ có 1 worker thread, không render song song nhiều video.
- **Hàng đợi Job lưu trong RAM:** `JobManager.jobs` lưu trong dictionary bộ nhớ, mất lịch sử trạng thái job khi restart server.
- **Hardcoded & cấu hình mặc định:** `DEFAULT_VOICE = "Hải Đăng"` hardcoded trong `core/tts.py`; cổng mặc định `8000` hardcoded trong `start.bat`; `max_upload_bytes = 1GB` trong `web.py`.
- **Không có cơ chế chống trùng lặp chuyên sâu:** Chưa có flip/mirror, xóa metadata EXIF/FFmpeg, hay biến đổi hash video tự động ngoài việc random điểm bắt đầu video nền.

---

## 7. Gợi ý xuất file

Toàn bộ báo cáo đã được lưu tại file [TOOL_OVERVIEW.md](file:///D:/Projects_code/Personal/crawler_tool/TOOL_OVERVIEW.md) ở thư mục gốc của dự án để bạn dễ sao chép hoặc gửi cho AI khác.
