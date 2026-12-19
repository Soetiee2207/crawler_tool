# Kế hoạch Nâng cấp Tool Làm Video TikTok (Bán tự động 80/20 + AI via `agy` CLI)

> Tài liệu triển khai chi tiết cho agent thực thi (Hydrogen). Tuân thủ đúng thứ tự Phase 1 → Phase 2 → Phase 3.

---

## 0. Quyết định kỹ thuật đã chốt

1. **AI Script Director**: Gọi trực tiếp **`agy` CLI** ở chế độ non-interactive (`subprocess.run`) với model **`gemini-4-hydrogen-low`** và `--effort low`, ép cấu trúc trả về bằng `--json-schema` + `--output-format json` + `--disable-slash-commands`. Không cần mua API key ngoài.
   - Lệnh chuẩn:
     ```bash
     agy --print --model gemini-4-hydrogen-low --effort low \
         --disable-slash-commands \
         --output-format json \
         --json-schema <path_to_schema.json> \
         --print-timeout 90s
     ```
   - Truyền prompt qua `stdin` (UTF-8) để tránh giới hạn độ dài command line trên Windows.
2. **UI/UX & Theme**:
   - Giao diện web chuyển sang **React 19 + TypeScript + Vite + Tailwind CSS v4 + `shadcn/ui`** (thư mục `frontend/`, build ra `frontend/dist/` và FastAPI mount trực tiếp).
   - Mặc định **Clean Light Mode** (Zinc/Neutral palette: nền `#FAFAFA`, surface `#FFFFFF`, border `#E4E4E7`, chữ `#09090B`, muted `#71717A`, accent `#E11D48` chỉ cho nút CTA chính) + nút toggle Dark Mode trên topbar.
   - **Chống rối chữ (Zero subtitle clutter)**: Bỏ toàn bộ các dòng `<p class="muted small">` giải thích dài dòng dưới tiêu đề/input/toolbar. Dùng nhãn ngắn 2–4 từ, `Badge` trạng thái ngắn và `Tooltip` (chỉ hiện khi hover icon `?`).
   - **Card video mặc định Light Mode** (`theme = "light"`, nền trắng `#FFFFFF`, chữ đen `#000000`, độ tương phản cao trên nền gameplay).
3. **Luồng làm việc (Human-in-the-loop 80/20)**:
   - Chọn bài từ **Kho bài** (hoặc dán nhanh bài + comment thô) → bấm **✨ AI Dựng kịch bản** → mở **Màn hình Duyệt kịch bản (Review 30s)**.
   - Tại màn hình Review, hỗ trợ cả 2 lựa chọn:
     - **🎬 Tạo TTS & Xuất video** (render trực tiếp).
     - **🎞 Mở Timeline chỉnh sâu** (chuyển dự án sang Editor Timeline đầy đủ để tinh chỉnh kéo thả).

---

## 1. Cấu trúc File Mới & File Cần Refactor

```text
crawler_tool/
├── materials/
│   └── assets_catalog.json            # [MỚI] Danh mục chuẩn hóa cho AI (Module 1)
├── threads_crawler/
│   ├── catalog.py                     # [MỚI] Scan materials/, sinh/load/validate assets_catalog.json
│   ├── guardrails.py                  # [MỚI] Sanitizer, 3-5 dòng, tách scene >7.5s, voice alternation, clamp meme 2-4s
│   ├── ai_director.py                 # [MỚI] Gọi `agy` CLI (--json-schema), parse & map sang Project draft
│   ├── config.py                      # [SỬA] Thêm ai_model, ai_effort, ai_timeout, default_theme="light", auto_ducking=True
│   ├── cards.py                       # [SỬA] Mặc định theme="light", thêm count_card_lines()
│   ├── video.py                       # [SỬA] Tích hợp guardrails, random bg start fallback, clamp meme 2-4s, Auto Audio Ducking
│   ├── web.py                         # [SỬA] API /api/catalog*, /api/ai/*; serve frontend/dist/ (fallback static/)
│   └── cli.py                         # [SỬA] Thêm subcommand `catalog-init`
└── frontend/                          # [MỚI] Vite + React + TS + Tailwind v4 + shadcn/ui
    ├── package.json
    ├── vite.config.ts                 # proxy /api, /files, /tts tới 127.0.0.1:8000 khi dev; build ra dist/
    └── src/
        ├── components/ui/             # shadcn/ui components
        ├── components/layout/         # Topbar, JobPill, ThemeToggle, SettingsDialog
        ├── lib/api.ts                 # Typed API client
        ├── types/index.ts             # TypeScript types khớp Pydantic models
        └── pages/
            ├── CrawlPage.tsx
            ├── LibraryPage.tsx        # Nút "✨ AI Dựng kịch bản" + Dialog nhập bài/comment thô
            ├── ReviewPage.tsx         # [MỚI] Bước duyệt kịch bản 30 giây (Module 3)
            ├── AssetsCatalogPage.tsx  # [MỚI] Quản lý context/mood/voices cho assets_catalog.json
            ├── EditorPage.tsx         # Trình dựng Timeline nâng cao (port sạch sang React + shadcn/ui)
            └── VideosPage.tsx
```

---

## 2. Chi tiết Triển khai từng Giai đoạn

### Phase 1: Module 1 (Catalog) & Module 4 (Hardcoded Guardrails + Render Engine)

#### 1.1. `threads_crawler/catalog.py` & `materials/assets_catalog.json`
- **Schema `assets_catalog.json`**:
  ```json
  {
    "version": 1,
    "voices": {
      "narrator":         { "voice_id": "Hải Đăng", "gender": "male",   "role": "Người kể bài gốc" },
      "comment_male_1":   { "voice_id": "Hải Đăng", "gender": "male",   "role": "Comment nam 1" },
      "comment_female_1": { "voice_id": "",         "gender": "female", "role": "Comment nữ 1" },
      "comment_male_2":   { "voice_id": "",         "gender": "male",   "role": "Comment nam 2" },
      "comment_female_2": { "voice_id": "",         "gender": "female", "role": "Comment nữ 2" }
    },
    "bgm": [
      { "id": "bgm_funny_01", "file_path": "funny/...", "mood": "funny_upbeat" }
    ],
    "memes": [
      { "id": "meme_cat_angry", "file_path": "Cat_memes/Angry-cat-meme-green-screen.mp4", "context": "tức giận, gắt", "default_duration": 3.0 }
    ],
    "sfx": [
      { "id": "sfx_vine_boom", "file_path": "vine-boom-sound-476.mp3", "context": "nhấn mạnh twist, sốc" }
    ]
  }
  ```
- **Chức năng trong `catalog.py`**:
  - `scan_and_merge_catalog() -> AssetCatalog`:
    - Quét `materials/background_musics`, `materials/meme_video`, `materials/sfx` (dùng `media.list_materials()`).
    - Tự động map mood BGM từ tên folder: `funny` → `funny_upbeat`, `sad` → `sad`, `scary` → `drama_tension`, còn lại → `chill`.
    - Tự tạo `id` slug duy nhất (không dấu, lowercase, `_`).
    - Tự gợi ý `context` ban đầu từ tên file/folder (ví dụ `Angry-cat-meme` → `"angry cat"`, folder `nhấn_mạnh` → `"nhấn mạnh"`) để người dùng sửa nhanh.
    - **Bảo toàn dữ liệu đã nhập**: Khi rescan, giữ nguyên `context`, `mood`, `default_duration`, `voices` của các `file_path` đã tồn tại; chỉ thêm file mới và loại bỏ file đã bị xóa khỏi ổ đĩa.
    - Tự điền `voices` mặc định từ `tts.list_voices()` (chọn 2 giọng nam và 2 giọng nữ có `featured` tốt nhất nếu còn trống).
  - `load_catalog()` / `save_catalog(catalog)`.
  - `compact_for_prompt(catalog) -> dict`: Chỉ giữ `voices` (tên role), `bgm` (`id`, `mood`), `memes` (`id`, `context`, `default_duration`), `sfx` (`id`, `context`) để gửi cho AI gọn token nhất.
- **CLI**: Thêm lệnh `threads-crawler catalog-init` trong `cli.py` gọi `scan_and_merge_catalog()` và in thống kê số lượng assets.

#### 1.2. `threads_crawler/guardrails.py` (Luật cứng chống Flop)
Implement các hàm thuần (dễ unit test):
1. **`sanitize_display_text(text: str) -> str`**:
   - Xóa link URL (`https?://\S+`, `www\.\S+`).
   - Xóa Markdown thừa: `**bold**` → `bold`, `__italic__` → `italic`, `~~strike~~` → `strike`, `` `code` `` → `code`, `#` heading ở đầu dòng (`^\s*#{1,6}\s+`).
   - Chuẩn hóa khoảng trắng: gộp nhiều space thành 1, gộp >2 newline liên tiếp thành 1 newline, `.strip()`.
2. **`count_card_lines(text: str, style: Literal["post", "comment"] = "post") -> int`**:
   - Dùng `cards.wrap(text, cards.font(cards.TEXT_SIZE), width)` để đếm chính xác số dòng khi vẽ lên card.
3. **`split_long_segment(seg: Segment, max_lines: int = 5) -> list[Segment]`**:
   - Nếu `count_card_lines(seg.display_text, ...)` > `max_lines`, tách thành 2+ segment liên tiếp bằng `cards.paginate(..., max_lines=max_lines)` (giữ `image_path` ở thẻ đầu, giữ `likes/replies/reposts` ở thẻ cuối).
4. **`split_segment_by_duration(seg: Segment, audio_duration: float, speed: float, max_sec: float = 7.5) -> list[Segment]`**:
   - Nếu `audio_duration / speed > max_sec`: chia đôi `display_text` và `read_text` tại dấu câu (`.`, `!`, `?`, `,`, `;`, `\n`) gần điểm giữa nhất (fallback khoảng trắng gần giữa nhất), trả về 2 `Segment` mới (thẻ 1 giữ ảnh gốc, thẻ 2 giữ thanh tương tác).
5. **`clamp_meme_duration(duration: float | None, source_duration: float) -> float`**:
   - Khóa cứng thời lượng meme trong khoảng `[2.0, 4.0]` giây: `min(source_duration, max(2.0, min(duration or 3.0, 4.0)))` (nếu `source_duration < 2.0` thì giữ `source_duration`).
6. **`enforce_voice_alternation(segments: list[Segment], catalog: AssetCatalog) -> list[Segment]`**:
   - Bài gốc (`kind == "post"`) dùng `catalog.voices["narrator"].voice_id`.
   - Các comment liên tiếp (`kind == "reply"`): luân phiên giới tính (`female` → `male` → `female` → `male`, xoay vòng `comment_female_1`, `comment_male_1`, `comment_female_2`, `comment_male_2`), đảm bảo không có 2 segment comment liền kề cùng giọng/giới tính.

#### 1.3. Refactor `cards.py`, `video.py`, `config.py`
- **`config.py`**:
  ```python
  class AppConfig(BaseModel):
      watermark_text: str = ""
      encoder: Literal["auto", "nvenc", "cpu"] = "auto"
      ai_model: str = "gemini-4-hydrogen-low"
      ai_effort: Literal["low", "medium", "high"] = "low"
      ai_timeout: int = 90
      default_theme: Literal["light", "dark"] = "light"
      auto_ducking: bool = True
  ```
- **`cards.py`**:
  - Đổi mặc định `theme: str = "light"` trong `render_card()`.
  - Đổi mặc định `max_lines: int = 5` trong `paginate()`.
- **`video.py`**:
  - Đổi `Project.theme` mặc định thành `"light"`.
  - Thêm `Project.auto_ducking: bool = True`, `Project.lock_meme_duration: bool = True`.
  - Đổi `build_script(..., max_lines: int = 5)` và chạy `guardrails.sanitize_display_text()` trước khi paginate.
  - Trong `Timeline.__init__` và `_render()`:
    - Chạy `sanitize_display_text()` lên `seg.display_text` trước khi vẽ card.
    - Nếu `p.lock_meme_duration` là `True`, áp dụng `clamp_meme_duration()` cho mọi `MemeItem`.
    - Nếu `p.background.start < 0` (hoặc truyền sentinel random), tự random `bg_start = random.uniform(0, max(0.0, bg_dur - total - 1.0))`.
    - **Auto Audio Ducking** (khi `p.auto_ducking` là `True` và có ít nhất 1 track nhạc nền):
      - Gom `voice` + `sfx` + `meme_audio` thành 1 nhánh foreground `[fg_mix]` (nếu chỉ có `voice` thì dùng trực tiếp `[voice]`).
      - Gom các track nhạc nền thành `[bgm_mix]`.
      - Dùng `asplit=2`:
        ```text
        [fg_mix]asplit=2[fg_out][fg_sc];
        [bgm_mix][fg_sc]sidechaincompress=threshold=0.02:ratio=8:attack=25:release=350:makeup=1[bgm_ducked];
        [fg_out][bgm_ducked]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95[aout]
        ```
      - Kết quả: khi có giọng đọc hoặc SFX, BGM tự động hạ xuống ~10–15%; khi vào khoảng nghỉ (`gap`, `tail`), BGM mượt mà nâng lại.

---

### Phase 2: Module 2 — AI Script Director (`threads_crawler/ai_director.py`)

#### 2.1. Pydantic Schema cho Structured Output
Tạo model `AIScriptScene` và `AIScriptPlan` trong `ai_director.py`:
- `AIScriptPlan`:
  - `title: str` (tiêu đề ngắn 5–8 từ)
  - `bgm_mood: Literal["funny_upbeat", "drama_tension", "chill", "sad"]`
  - `bgm_id: str | None`
  - `scenes: list[AIScriptScene]`
- `AIScriptScene`:
  - `source_type: Literal["post", "comment"]`
  - `source_code: str` (mã bài/comment gốc để map lại `username`, `avatar_path`, `likes`, `image_path`)
  - `username: str`
  - `display_text: str` (văn bản sạch hiển thị lên thẻ, ≤ 5 dòng)
  - `tts_text: str` (văn bản tối ưu cho VieNeu-TTS: mở rộng viết tắt, teencode, đọc số và tiếng Anh bồi thành chữ tiếng Việt tự nhiên)
  - `voice_role: Literal["narrator", "comment_male_1", "comment_female_1", "comment_male_2", "comment_female_2"]`
  - `use_original_image: bool` (ưu tiên `True` ở scene 1 nếu bài có ảnh)
  - `meme_id: str | None`
  - `meme_duration: float | None` (2.0–4.0s)
  - `sfx_id: str | None`

#### 2.2. Gọi `agy` CLI an toàn & ổn định
- Xuất `AIScriptPlan.model_json_schema()` ra file tạm (hoặc cache tại `.cache/ai_script_schema.json`).
- Kiểm tra `shutil.which("agy")` (nếu không thấy, báo lỗi rõ ràng).
- Chạy `subprocess.run`:
  ```python
  cmd = [
      agy_bin,
      "--print",
      "--model", cfg.ai_model,       # mặc định "gemini-4-hydrogen-low"
      "--effort", cfg.ai_effort,     # mặc định "low"
      "--disable-slash-commands",
      "--output-format", "json",
      "--json-schema", str(schema_path),
      "--print-timeout", f"{cfg.ai_timeout}s",
  ]
  ```
- Đọc JSON từ `stdout`, hỗ trợ cả 2 trường hợp: `agy --output-format json` trả trực tiếp object hoặc bọc trong envelope (vd `{"result": ...}` / `{"text": ...}` — parse và validate bằng `AIScriptPlan.model_validate(...)`).
- Nếu bài gốc không nằm trong SQLite (người dùng dán tay `raw_post` + `raw_comments`), vẫn dựng `AIScriptPlan` và map sang `Project` draft bình thường.

#### 2.3. Quy tắc trong System Prompt của AI Director
- Tổng số từ của toàn bộ `tts_text` bắt buộc trong khoảng **110–160 từ tiếng Việt** (~35–55 giây).
- Nếu bài gốc quá dài: tự tóm tắt, cắt mở bài rườm rà, đánh thẳng vào tình huống gây ức chế/tò mò ngay câu đầu tiên.
- Lọc **4–6 comment** mặn/gắt/gây tranh luận nhất từ danh sách 10–30 comment thô, sắp xếp theo mạch cao trào (tăng dần độ gắt/hài).
- Mỗi scene `display_text` tối đa **3–5 dòng** (~25–35 từ), không Markdown, không URL.
- `tts_text` phiên âm sạch cho TTS (`ko` → `không`, `500k` → `năm trăm ca`, `ngày 15` → `ngày mười lăm`, `drama` → `đơ ra ma` hoặc giữ nguyên từ VieNeu đọc tốt).
- Chọn `meme_id` từ danh sách catalog cung cấp (chỉ chèn ở 2–4 điểm nhấn, không spam mọi scene), `sfx_id` cho hook/chuyển cảnh/twist, và `bgm_id` khớp `bgm_mood`.

#### 2.4. Hậu xử lý & API Endpoints (`web.py`)
Sau khi nhận `AIScriptPlan`:
1. Chạy `guardrails.sanitize_display_text()` lên mọi `display_text`.
2. Map `source_code` về metadata gốc (`avatar_path`, `verified`, `likes`, `replies`, `reposts`, `published_at`, `image_path` ở scene 1 nếu bài có ảnh).
3. Xác thực `meme_id`, `sfx_id`, `bgm_id` tồn tại trong `assets_catalog.json` (nếu AI bịa ID → bỏ qua thay vì crash).
4. Áp dụng `clamp_meme_duration()` (2–4s) và `enforce_voice_alternation()`.
5. Random `background` + `background.start` từ `materials/background_videos/`.
6. Tính các chỉ số kiểm tra nhanh trả về kèm response: `word_count`, `estimated_duration`, danh sách `warnings` theo từng scene (vd: `lines > 5`).

**API Endpoints mới trong `web.py`**:
- `GET /api/catalog` — trả `assets_catalog.json` (tự scan nếu chưa tồn tại).
- `PUT /api/catalog` — lưu chỉnh sửa `assets_catalog.json`.
- `POST /api/catalog/rescan` — scan lại `materials/` và merge.
- `POST /api/ai/direct` — nhận `{ post_code?: str, raw_post?: {...}, raw_comments?: [...], extra_instruction?: str }`, trả `{ plan, project, stats, warnings }`.
- `POST /api/ai/check-pacing` — nhận `{ segments, voice, precision, speed }`, chạy TTS cache cho từng segment, trả thời lượng thực từng thẻ + đánh dấu các thẻ `> 7.5s`.
- `POST /api/ai/split-segment` — nhận `{ segment, audio_duration, speed }`, trả 2 segment đã tách đôi bằng `guardrails.split_segment_by_duration()`.

---

### Phase 3: Nâng cấp UI/UX với `shadcn/ui` & Màn hình Duyệt Kịch Bản 30s

#### 3.1. Khởi tạo `frontend/`
- Setup trong `D:\Projects_code\Personal\crawler_tool\frontend`:
  - `npm create vite@latest . -- --template react-ts`
  - Cài `tailwindcss`, `@tailwindcss/vite`, `lucide-react`, `clsx`, `tailwind-merge`, `class-variance-authority`, `sonner`.
  - Khởi tạo `shadcn/ui` (style `new-york`, base color `zinc`, CSS variables) và cài các component cần dùng: `button`, `card`, `badge`, `input`, `textarea`, `select`, `dialog`, `tabs`, `switch`, `tooltip`, `scroll-area`, `separator`, `popover`, `command` (Combobox tìm meme/SFX nhanh).
- Cập nhật `web.py`: mount `frontend/dist/` làm static root nếu thư mục tồn tại (fallback về `threads_crawler/static/`), hỗ trợ SPA routing.

#### 3.2. Thiết kế Clean UI (ít chữ, không spam subtitle)
- **Màu sắc**:
  - Light mode mặc định (`bg-zinc-50`, card `bg-white border-zinc-200`, text `text-zinc-950`, muted `text-zinc-500`, primary CTA `bg-rose-600 hover:bg-rose-700 text-white`).
  - Toggle Dark Mode (`bg-zinc-950`, card `bg-zinc-900 border-zinc-800`) nằm gọn ở góc phải Topbar.
- **Topbar 1 dòng tối giản**:
  - Logo gọn `Threads → TikTok`
  - 5 tab: `Crawl` · `Kho bài` · `Duyệt AI` (hoặc `Tạo video`) · `Tài nguyên` · `Video đã xuất`
  - Bên phải: `JobStatusPill` (chỉ hiện khi có job chạy), nút `ThemeToggle`, nút `Cài đặt` (icon bánh răng).
- **Quy tắc chống chữ thừa**:
  - Tuyệt đối không đặt đoạn văn hướng dẫn 2–3 dòng dưới heading hay toolbar.
  - Label input ngắn tối đa 3–4 từ. Mọi giải thích kỹ thuật đưa vào `<Tooltip>` gắn icon `?` kích thước 14px.

#### 3.3. Màn hình Duyệt Kịch Bản Nhanh — `ReviewPage.tsx` (Module 3)
- **Điểm vào**:
  1. Từ **Kho bài**: bấm nút **✨ AI Dựng** trên bất kỳ bài viết nào (gửi `post_code` lên `POST /api/ai/direct`).
  2. Nút **+ Dán bài & comment thô**: mở Dialog gọn gồm 2 ô (`Nội dung bài viết` + `Danh sách comment, mỗi dòng 1 comment`) → bấm **✨ Tạo kịch bản AI**.
- **Giao diện Review (mục tiêu duyệt xong trong ~30 giây)**:
  - **Sticky Action Bar trên cùng**:
    - Input `Tên video`
    - Badge số từ (`138 từ` — xanh khi `110–160`, cam khi ngoài khoảng) + Badge thời lượng (`~46s`)
    - Select nhanh `BGM` (nhóm theo `mood`) + Switch `Ducking` + Switch `Card Light/Dark`
    - Nút phụ: **Kiểm tra nhịp TTS** (gọi `/api/ai/check-pacing` để đo giây thật)
    - Nút phụ: **Chỉnh Timeline** (lưu Project draft & mở `EditorPage`)
    - Nút chính (Rose CTA): **🎬 Tạo TTS & Xuất video** (gọi `/api/render` ngay)
  - **Danh sách Scene Card**:
    - Header card: `#1`, Badge `Bài gốc` / `Comment`, `@username`, Select `Giọng đọc` (đã tự luân phiên), nút ↑/↓ đổi thứ tự, nút Xóa.
    - Body 2 cột gọn (desktop) / xếp dọc (mobile):
      - Cột trái: `Hiển thị` (`Textarea` + badge `3/5 dòng` đổi màu cam nếu > 5 dòng + toggle giữ ảnh gốc nếu bài có ảnh).
      - Cột phải: `Đọc TTS` (`Textarea` + nút `▶ Nghe thử` 1 click + badge giây thật nếu đã check).
    - Footer card (1 dòng ngang gọn):
      - Combobox chọn `Meme` (tìm theo tên hoặc `context`) + input thời lượng (`2.0–4.0s`)
      - Combobox chọn `SFX` (tìm theo tên hoặc `context`, có nút nghe thử nhanh)
      - Nếu cảnh báo `> 5 dòng` hoặc `> 7.5s`: hiện Badge cam + nút **✂️ Tách đôi**.

#### 3.4. Tab Tài nguyên (`AssetsCatalogPage.tsx`) & Các tab hiện có
- **Tài nguyên**: 4 sub-tab (`Memes`, `SFX`, `BGM`, `Giọng đọc`) dạng bảng chỉnh inline cực nhanh (`context`, `mood`, `default_duration`, map `voice_role`) + nút **Quét lại thư mục** + nút **Lưu**.
- **Crawl / Kho bài / Video đã xuất / Cài đặt**: Refactor gọn sang `shadcn/ui`, giữ nguyên toàn bộ chức năng đang chạy ổn định. Trong **Cài đặt**, thêm mục cấu hình `agy` CLI (`Model`: `gemini-4-hydrogen-low`, `Effort`: `low`, `Timeout`: `90s`, `Auto Ducking`, `Card Theme mặc định`).
- **Editor Timeline (`EditorPage.tsx`)**: Giữ nguyên tính năng Canvas preview + Timeline kéo thả + Inspector, đồng bộ style shadcn/ui Clean Light/Dark.

---

## 3. Tiêu chí Nghiệm thu (Verification Checklist)

- [ ] Chạy `uv run threads-crawler catalog-init` sinh ra `materials/assets_catalog.json` đầy đủ 59 memes, 60 sfx, 12 bgm, 5 voice roles; chạy lại lần 2 không mất `context` đã sửa tay.
- [ ] Unit test cho `guardrails.py`: sanitizer xóa sạch Markdown/URL, đếm dòng chính xác, tách scene > 7.5s, clamp meme đúng `[2.0, 4.0]`, voice alternation không trùng 2 comment liên tiếp.
- [ ] Gọi `POST /api/ai/direct` bằng `agy --print --model gemini-4-hydrogen-low --effort low --json-schema ...` trả về kịch bản 110–160 từ hợp lệ trong 1 lần gọi.
- [ ] Render thử 1 video hoàn chỉnh: card mặc định nền trắng chữ đen, ảnh gốc ở scene 1 (nếu có), meme hiển thị 2–4s, nhạc nền tự động hạ âm lượng rõ rệt khi có giọng đọc/SFX (Auto Audio Ducking).
- [ ] `npm run build` trong `frontend/` thành công không lỗi TypeScript; chạy `start.bat` mở `http://127.0.0.1:8000` hiển thị giao diện Clean Light Mode (shadcn/ui), không spam subtitle, duyệt kịch bản → render trơn tru.
