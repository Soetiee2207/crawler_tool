# Kế hoạch V2: Chuẩn hóa Mã nguồn & Tinh gọn UI/UX (Dành cho Helium)

> **Mục tiêu:** Đưa dự án `crawler_tool` về cấu trúc sạch, rõ ranh giới, dễ bảo trì (không còn code chết/shim thừa/file 1.700 dòng), sửa các lỗi kỹ thuật tồn đọng và nâng cấp toàn diện UI/UX theo luồng công việc thực tế.
>
> **Nguyên tắc thực thi cho Helium:**
> 1. Làm tuần tự **Phase 1 → Phase 6**, không nhảy cóc.
> 2. **Tuyệt đối giữ nguyên cách ly kiến trúc**: `core/` không bao giờ chứa chữ hoặc import từ `threads` / `affiliate`; `pipelines/threads` và `pipelines/affiliate` không bao giờ import chéo nhau (được kiểm soát bởi `tests/test_architecture_isolation.py`).
> 3. **Sau MỖI Phase**, bắt buộc chạy kiểm chứng:
>    - Backend: `uv run python -m unittest discover -s tests -q`
>    - Frontend (từ Phase 3 trở đi): `cd frontend && npx tsc --noEmit && npm run build`
> 4. **Không đụng vào** dữ liệu người dùng (`data/`, `workspace/`, `materials/`, `.browser_profile/`, `config.json`).

---

## 0. Bản đồ vấn đề hiện tại (Audit nhanh)

| Khu vực | Hiện trạng đang rối / lỗi | Hướng xử lý chuẩn |
| --- | --- | --- |
| `threads_crawler/` | Còn **18 file shim 1 dòng** (`from ... import *`) + `video.py` facade, không còn code app nào dùng ngoại trừ `cli.py` và `tests/test_upgrade.py`. | Xóa toàn bộ shim thừa; giữ `threads_crawler/` làm gói entrypoint siêu gọn (`__init__.py`, `__main__.py`, `cli.py`, `web.py`, `assets/app_icon.*`). |
| `threads_crawler/static/` | **~4.000 dòng** HTML/CSS/JS vanilla cũ đã bỏ hoang vì app chạy React (`frontend/`). | Xóa hoàn toàn `threads_crawler/static/`, chỉ serve `frontend/dist/`. |
| `asset_crawlers` | Bị xé đôi ở 2 nơi: `core/asset_crawlers/` (memescreens, audibleatlas) và `pipelines/threads/asset_crawlers/` (greenscreen, sfx, vlipsy) dù cùng tải tài nguyên dùng chung vào `materials/`. | Gom toàn bộ trình tải tài nguyên dùng chung về `core/asset_crawlers/` (kiểm tra sạch từ khóa `threads`/`affiliate` trong file để qua test isolation). |
| Rác & trùng lặp repo | Font `NotoSans` trùng ở `core/assets/fonts/` và `threads_crawler/assets/fonts/`; `.gitignore` lặp dòng `config.json`; còn file rác `7449001.mp4`, `7449001.info.json`; `frontend/tsconfig.tsbuildinfo` và `frontend/dist/` đang bị track trong Git. | Xóa bản trùng và file rác, gỡ `frontend/dist/` & `tsconfig.tsbuildinfo` khỏi Git (`git rm --cached`, vẫn giữ trên đĩa cho icon Desktop), chuẩn hóa `.gitignore`, giữ nguyên `PLAN.md` v1, cập nhật `README.md`. |
| Bug race condition | `core/media.py:normalized_music()` dùng chung 1 file `.tmp.m4a` không có lock → crash `PermissionError: [WinError 32]` khi `warm_music` chạy song song trên Windows (đã tái hiện ngay khi chạy unittest!). | Thêm `threading.Lock` theo path + tên file tạm duy nhất theo `pid/tid/uuid`. |
| Frontend God Files | `EditorPage.tsx` (**1.750 dòng**), `ReviewPage.tsx` (771 dòng), `AffiliatePage.tsx` (748 dòng), `AssetsCatalogPage.tsx` (551 dòng) nhồi nhét mọi thứ vào 1 file. `api.ts` dồn chung mọi domain. | Tách thành module theo domain (`lib/api/*`, `components/shared/*`, `hooks/*`, `pages/editor/*`, `pages/affiliate/*`, `pages/review/*`). |
| Bug & UX yếu trên UI | Trùng badge `Có ảnh gốc` + `Có ảnh` ở `ReviewPage`; gọi `api.saveProject` mọi phím bấm (không debounce); dùng `window.confirm()`; Topbar nhồi 7 tab trộn 2 luồng Threads & Affiliate; thiếu preview meme video, thiếu quản lý Video nền, thiếu Undo/shortcuts trong Editor, thiếu lọc/copy ở Videos. | Tách Mode Switcher (`Threads` \| `Affiliate`), thống nhất `ConfirmDialog`, nâng cấp từng màn hình theo đúng quy trình làm video. |

---

## Cấu trúc Thư mục Mục tiêu (Sau khi hoàn tất)

```text
crawler_tool/
├── core/                         # Động cơ lõi hoàn toàn độc lập nghiệp vụ
│   ├── asset_crawlers/           # Hợp nhất toàn bộ crawler tài nguyên (memescreens, audibleatlas, greenscreen, vlipsy, myinstants, ai_tagger)
│   ├── assets/fonts/             # Nguồn font duy nhất
│   ├── ai_runner.py
│   ├── cards.py
│   ├── catalog.py
│   ├── cleanup.py
│   ├── config.py
│   ├── image_sheet.py
│   ├── jobs.py
│   ├── media.py
│   ├── renderer.py
│   ├── sanitizer.py
│   ├── spec.py
│   ├── timeline.py
│   ├── tts.py
│   └── validator.py
├── pipelines/
│   ├── threads/                  # Nghiệp vụ Threads (cách ly hoàn toàn Affiliate)
│   └── affiliate/                # Nghiệp vụ Affiliate (cách ly hoàn toàn Threads)
├── threads_crawler/              # Lớp Host Shell & CLI entrypoint siêu gọn (4 file .py)
│   ├── __init__.py
│   ├── __main__.py
│   ├── cli.py
│   ├── web.py
│   └── assets/                   # Chỉ giữ app_icon.ico & app_icon.png
├── frontend/src/
│   ├── components/
│   │   ├── ui/                   # shadcn/ui primitives
│   │   ├── shared/               # ConfirmDialog, EmptyState, AssetCombobox, AudioPlayButton
│   │   └── layout/               # Topbar, JobCenterPopover, SettingsDialog
│   ├── hooks/                    # useDebouncedCallback, useUndoStack, useKeyboardShortcuts
│   ├── lib/
│   │   ├── api/                  # client.ts, core.ts, threads.ts, affiliate.ts, index.ts
│   │   ├── timeline.ts
│   │   └── utils.ts
│   └── pages/
│       ├── crawl/                # CrawlPage + SourcesPanel
│       ├── library/              # LibraryPage + PostDetailDialog + BulkActionBar
│       ├── review/               # ReviewPage + SceneCard + RawInputDialog + CardPreviewModal
│       ├── editor/               # EditorPage + CanvasStage + TimelinePanel + InspectorPanel + AssetDrawer + PreflightDialog + usePlayback
│       ├── catalog/              # AssetsCatalogPage + CrawlAssetsDialog + MediaUploadButton + BackgroundsTab
│       ├── videos/               # VideosPage + VideoCard
│       └── affiliate/            # AffiliatePage + ProductSidebar + IngestStep + VaultStep + ScriptRenderStep
├── tests/                        # Import trực tiếp từ core / pipelines / threads_crawler.{cli,web}
├── launcher.pyw
├── start.bat
├── pyproject.toml
├── PLAN.md
├── PLAN_V2.md
└── README.md
```

---

## Phase 1: Dọn dẹp Repository, Xóa Dead Code & Chuẩn hóa Kiến trúc Backend

### Công việc chi tiết
1. **Hợp nhất `asset_crawlers` vào `core/asset_crawlers/`**:
   - Di chuyển 3 file từ `pipelines/threads/asset_crawlers/`:
     - `greenscreen.py` → `core/asset_crawlers/greenscreen.py`
     - `vlipsy.py` → `core/asset_crawlers/vlipsy.py`
     - `sfx.py` → `core/asset_crawlers/myinstants.py` (đặt tên rõ nguồn để phân biệt với `audibleatlas.py`)
   - Xóa thư mục rỗng `pipelines/threads/asset_crawlers/`.
   - **Quan trọng:** Kiểm tra nội dung 3 file vừa chuyển — đảm bảo **không chứa chuỗi `"threads"` hay `"affiliate"`** (kể cả trong comment/User-Agent/logger) và không import từ `pipelines`/`threads_crawler` để vượt qua `tests/test_architecture_isolation.py`.
   - Cập nhật `threads_crawler/cli.py`: sửa `cmd_memes`, `cmd_greenscreen`, `cmd_sfx` import trực tiếp từ `core.asset_crawlers.{vlipsy, greenscreen, myinstants}`.

2. **Xóa 18 file shim 1 dòng & `video.py` facade trong `threads_crawler/`**:
   - Xóa các file: `ai_director.py`, `cards.py`, `catalog.py`, `cleanup.py`, `config.py`, `crawler.py`, `extract.py`, `greenscreen.py`, `guardrails.py`, `jobs.py`, `keywords.py`, `media.py`, `pipeline.py`, `quality.py`, `sfx.py`, `storage.py`, `tts.py`, `vlipsy.py`, `video.py`.
   - Cập nhật `tests/test_upgrade.py` (và mọi file trong `tests/` nếu có): import trực tiếp từ `core` (`cards`, `catalog`, `cleanup`, `media`, `sanitizer`, `spec`, `timeline`, `validator`), `pipelines.threads` (`director`, `script_builder`, `spec_adapter`, `storage`), và `threads_crawler` (`cli`, `web`).
   - Giữ `threads_crawler/__init__.py` tối giản (chỉ docstring + `__version__`).

3. **Xóa giao diện legacy `threads_crawler/static/` và tài nguyên trùng lặp**:
   - Xóa toàn bộ thư mục `threads_crawler/static/`.
   - Xóa thư mục `threads_crawler/assets/fonts/` (đã có bản chính ở `core/assets/fonts/`). Kiểm tra `core/cards.py` chỉ đọc từ `core/assets/fonts/`.
   - Trong `threads_crawler/web.py`: bỏ `STATIC_DIR`, chỉ mount `FRONTEND_DIST_DIR`; nếu `frontend/dist/index.html` chưa build, trả trang thông báo rõ ràng hướng dẫn chạy `cd frontend && npm run build`.
   - Xóa file rác ở root: `7449001.mp4`, `7449001.info.json`.
   - Dọn `.gitignore` và hủy track file build:
     - Xóa dòng `config.json` bị lặp, xóa `7449001.*`.
     - Thêm `frontend/tsconfig.tsbuildinfo` và `frontend/dist/` vào `.gitignore`.
     - Chạy `git rm -r --cached frontend/dist frontend/tsconfig.tsbuildinfo` để **gỡ khỏi Git nhưng vẫn giữ nguyên thư mục `frontend/dist/` trên đĩa** (đảm bảo icon shortcut Desktop `Threads Studio` vẫn chạy bình thường; sau mỗi lần sửa Frontend đều chạy `npm run build` để cập nhật bản build trên đĩa).

4. **Cập nhật `README.md` (giữ nguyên `PLAN.md` & `PLAN_V2.md`)**:
   - **Không xóa `PLAN.md`** (giữ làm lịch sử v1).
   - Cập nhật `README.md` phản ánh đúng kiến trúc `core/`, `pipelines/{threads,affiliate}`, `frontend/`, hướng dẫn `cd frontend && npm run build`, và các lệnh CLI hiện có (`catalog-init`, `crawl-memes`, `crawl-sfx`, `install-shortcut`).

### Tiêu chí nghiệm thu Phase 1
- `threads_crawler/` chỉ còn 4 file Python (`__init__.py`, `__main__.py`, `cli.py`, `web.py`) + `assets/app_icon.{ico,png}`.
- Không còn `threads_crawler/static/` và `pipelines/threads/asset_crawlers/`.
- `uv run python -m unittest discover -s tests -q` pass 100% (bao gồm `test_architecture_isolation.py`).

---

## Phase 2: Sửa lỗi Kỹ thuật Backend & Mở rộng API cho UX mới

### Công việc chi tiết
1. **Fix bug race condition `WinError 32` trong `core/media.py`**:
   - Trong `core/media.py`:
     - Thêm `_NORM_LOCKS: dict[str, threading.Lock]` + `_NORM_LOCKS_GUARD = threading.Lock()`.
     - Trong `normalized_music(src: Path)`: acquire lock theo `str(out)`, double-check `if out.exists(): return out`, ghi file tạm bằng `out.with_name(f"{out.stem}.{os.getpid()}.{threading.get_ident()}.tmp.m4a")`, sau đó `tmp.replace(out)` và dọn `tmp` trong `except`.
   - Trong `threads_crawler/web.py`: chỉ chạy `warm_music` 1 lần (hoặc truyền cờ `warm_cache: bool = True` vào `create_app(..., warm_cache=True)`, các test truyền `warm_cache=False` hoặc dùng lock an toàn để không bao giờ bắn traceback nền).

2. **Tối ưu & Mở rộng API Tài nguyên (`threads_crawler/web.py` & `core/media.py`)**:
   - **Cache kết quả `detect_key_color`** trên đĩa (giống `probe()`, lưu chung hoặc tag `keycolor` trong `.cache/thumbs/`) để `GET /api/materials` phản hồi tức thì thay vì chạy FFmpeg mỗi lần mở app.
   - **Mở rộng `POST /api/materials/upload`**: thêm query param `kind: Literal["memes", "music", "sfx", "backgrounds"] = "memes"` và `category: str = ""` để người dùng có thể upload trực tiếp Video nền, Nhạc nền, SFX và Meme từ giao diện web; tự gọi `catalog.scan_and_merge_catalog()` sau khi upload xong.
   - **Thêm `DELETE /api/materials/{kind}/{path:path}`**: dùng `media.safe_material()` để xác thực an toàn tuyệt đối (chặn path traversal), xóa file trên ổ đĩa và tự rescan `assets_catalog.json`.

3. **Nâng cấp Job Manager (`core/jobs.py` & `threads_crawler/web.py`)**:
   - Thêm method `jobs.clear_finished() -> int` (xóa các job có trạng thái `done`, `error`, `cancelled`).
   - Thêm endpoint `DELETE /api/jobs/finished` trong `web.py`.

4. **Bổ sung tiện ích nhỏ cho Threads & Affiliate Routers**:
   - `pipelines/threads/router.py`: thêm `POST /api/posts/bulk-delete` (nhận `{ codes: list[str] }`) và `POST /api/posts/bulk-star` (nhận `{ codes: list[str], starred: bool }`) phục vụ thanh hành động hàng loạt ở Kho bài.
   - `pipelines/affiliate/router.py` & `store.py`: thêm `DELETE /api/affiliate/products/{product_id}` (xóa record DB + thư mục sản phẩm an toàn qua `get_product_paths`) để người dùng dọn các sản phẩm tạo nhầm.

5. **Bổ sung Unit Test cho các sửa đổi mới**:
   - Test gọi song song `normalized_music()` từ 4 thread cùng lúc không lỗi `PermissionError`.
   - Test `DELETE /api/materials/...` chặn `../` traversal và xóa đúng file trong temp dir.
   - Test `jobs.clear_finished()` và bulk post actions.

### Tiêu chí nghiệm thu Phase 2
- Chạy `uv run python -m unittest discover -s tests -q` pass 100% và **không còn bất kỳ `Exception in thread warm-music` nào trên stderr**.

---

## Phase 3: Tái cấu trúc Kiến trúc Frontend (Modularization & Shared Primitives)

> **Mục tiêu Phase 3:** Chia nhỏ các file quá lớn mà **giữ nguyên 100% chức năng đang chạy**, tạo nền móng sạch trước khi nâng cấp UI/UX ở Phase 4–6.

### Công việc chi tiết
1. **Tách `frontend/src/lib/api.ts` thành thư mục `frontend/src/lib/api/`**:
   - `client.ts`: hàm `request<T>()` + `materialFileUrl`, `materialThumbUrl`.
   - `core.ts`: config, storage, materials (list/upload/delete), catalog, asset crawlers, voices, jobs (list/cancel/clearFinished), shutdown.
   - `threads.ts`: crawl, keywords, sources, queries, posts (CRUD + bulk), AI director/pacing/split/sync, TTS, script, card, preview, render, projects, videos.
   - `affiliate.ts`: toàn bộ endpoint `/api/affiliate/*`.
   - `index.ts`: gom export `api` (giữ tương thích ngược để không phải sửa ồ ạt) + export từng client nhỏ (`coreApi`, `threadsApi`, `affiliateApi`).

2. **Tạo bộ Shared UI Components & Hooks**:
   - `components/shared/ConfirmDialog.tsx`: thay thế toàn bộ `window.confirm()` trong app (hỗ trợ `variant="destructive"`, tiêu đề, mô tả ngắn, nhãn nút xác nhận).
   - `components/shared/EmptyState.tsx`: trạng thái trống đồng nhất (icon + tiêu đề + nút CTA).
   - `components/shared/AudioPlayButton.tsx`: nút phát/dừng audio dùng chung 1 trình phát đơn (bấm bài mới tự dừng bài cũ, bấm lại chính nó thì dừng).
   - `components/shared/AssetCombobox.tsx`: chuyển từ `components/AssetCombobox.tsx` sang `components/shared/`.
   - `hooks/useDebouncedCallback.ts`: debounce auto-save (600ms) cho `ReviewPage` và `EditorPage`, kèm trạng thái `saveState: "idle" | "saving" | "saved"`.
   - `hooks/useUndoStack.ts`: quản lý Undo/Redo (`push`, `undo`, `redo`, `canUndo`, `canRedo`, tối đa 30 bước) cho `EditorPage`.

3. **Chia nhỏ `EditorPage.tsx` (1.750 dòng → ~6 module gọn dưới 300 dòng mỗi file)**:
   - `pages/editor/types.ts`: `Selection`, `POSITIONS`, helpers.
   - `pages/editor/canvasDraw.ts`: hàm thuần `chromaDraw()` và `drawStageFrame()`.
   - `pages/editor/usePlayback.ts`: quản lý refs media, `pauseAllMedia`, `syncMediaAt`, `requestAnimationFrame` loop.
   - `pages/editor/CanvasStage.tsx`: khung preview 9:16 (Live Canvas / MP4 Preview), thanh Play/Pause/Scrub, kéo-thả vị trí thẻ & meme.
   - `pages/editor/TimelinePanel.tsx`: 6 track timeline + zoom + thanh kéo playhead.
   - `pages/editor/InspectorPanel.tsx`: chỉnh thuộc tính item đang chọn (Segment / Meme / SFX / Text / Music / Project settings).
   - `pages/editor/AssetDrawer.tsx`: thư viện chọn nhanh Meme / SFX / Nhạc / Nền + nút Upload.
   - `pages/editor/PreflightDialog.tsx`: hộp thoại báo cáo Preflight trước khi xuất.
   - `pages/editor/EditorPage.tsx`: component điều phối gọn gàng (~200 dòng).

4. **Chia nhỏ `ReviewPage.tsx` và `AffiliatePage.tsx`**:
   - `pages/review/`: tách `ReviewActionBar.tsx`, `SceneCard.tsx`, `RawInputDialog.tsx`, `ReviewPage.tsx`.
   - `pages/affiliate/`: tách `ProductSidebar.tsx`, `IngestStep.tsx`, `VaultStep.tsx`, `ScriptRenderStep.tsx`, `AffiliatePage.tsx`.

### Tiêu chí nghiệm thu Phase 3
- Không còn file `.tsx` nào vượt quá **450 dòng**.
- Không còn bất kỳ lệnh `window.confirm` / `confirm(` nào trong `frontend/src/`.
- `cd frontend && npx tsc --noEmit && npm run build` thành công không lỗi/warning nghiêm trọng.

---

## Phase 4: Tinh gọn Navigation Shell & Job Center (UI/UX Tổng thể)

### Công việc chi tiết
1. **Tách không gian làm việc trên `Topbar.tsx` (Workspace Mode Switcher)**:
   - Bên trái Topbar: Logo gọn + bộ chuyển 2 chế độ dạng Segmented Pill:
     - **Threads** (mặc định): hiện 5 tab theo đúng thứ tự sản xuất: `Crawl` → `Kho bài` → `Duyệt AI` → `Pre-Export` → `Video` + nút `Tài nguyên`.
     - **Affiliate**: hiện `Affiliate Studio` + `Tài nguyên` (dùng chung).
   - Hiển thị **chấm/badge nhỏ** trên tab `Duyệt AI` / `Pre-Export` khi đang có dự án mở dở (vd: `Duyệt AI •`), giúp người dùng biết ngay trạng thái làm việc.
   - Ghi nhớ `workspaceMode` và `activeTab` vào `localStorage`.

2. **Nâng cấp `JobCenterPopover.tsx` & Thông báo hoàn thành (Actionable Toasts)**:
   - Trong `App.tsx`, theo dõi chuyển trạng thái job từ `running/queued` → `done` hoặc `error`:
     - Job `crawl` xong → `toast.success("Crawl hoàn tất", { action: { label: "Mở Kho bài", onClick: () => setTab("library") } })`.
     - Job `render` xong → `toast.success("Xuất video hoàn tất", { action: { label: "Xem Video", onClick: () => setTab("videos") } })` (và tự refresh danh sách dự án/video).
     - Job `assets` xong → tự reload catalog/materials + toast mở `Tài nguyên`.
     - Job lỗi → `toast.error(...)` kèm nút mở chi tiết lỗi.
   - Trong `JobCenterPopover`:
     - Thêm thanh progress bar trực quan cho job đang chạy.
     - Cho phép bấm vào từng job để mở rộng xem `detail` + 10 dòng `log` cuối (rất hữu ích khi debug lỗi crawl/render).
     - Thêm nút **"Dọn đã xong"** gọi `DELETE /api/jobs/finished`.

3. **Hoàn thiện `SettingsDialog.tsx`**:
   - Chia làm 3 nhóm gọn bằng Separator: **Xuất video** (Watermark, Encoder + badge trạng thái NVENC xanh/vàng, Auto Ducking, Card theme), **AI Director** (Model `agy`, Effort, Timeout), **Lưu trữ cục bộ** (biểu đồ thanh tỷ lệ dung lượng Video / Kho bài / Model TTS / Cache + nút Dọn cache).

### Tiêu chí nghiệm thu Phase 4
- Topbar sạch, thoáng trên cả màn hình 1280px, không còn tràn/trộn tab giữa 2 sản phẩm.
- Khi 1 job chạy xong, toast hiện nút nhảy thẳng tới trang đích trong 1 click.

---

## Phase 5: Tinh gọn & Bổ sung Tính năng cho Luồng Threads

### 1. Màn hình Crawl (`pages/crawl/CrawlPage.tsx`)
- **Tinh gọn giao diện:**
  - Chuyển 3 ô Textarea xếp chồng thành **Tabs chọn nguồn nhanh**: `Link bài` | `Tài khoản (@user)` | `Từ khóa / #Hashtag` (hiển thị badge số dòng đã nhập trên từng tab để vẫn hỗ trợ nhập gộp nhiều nguồn cùng lúc).
  - Gom 7 ô thông số (`limit`, `replies`, `branches`, `expand_pages`, `max_age`, `min_likes`, `min_replies`) + 4 switches vào khối **Collapsible "Bộ lọc & Tùy chọn nâng cao"** (mặc định thu gọn, dòng tiêu đề hiện tóm tắt ngắn: `20 bài · 25 cmt · 30 ngày · Lọc rác`).
- **Tính năng thêm:**
  - **Gợi ý từ khóa** trong tab Từ khóa: gọi `GET /api/keywords` (API đã có sẵn!), click chip để thêm nhanh vào ô nhập.
  - **Nút 1-click "Crawl ngay tất cả nguồn"** trong card Tài khoản nguồn + hiển thị thời gian `last_crawled` dạng tương đối (`2 giờ trước`, `Chưa crawl`).
  - Disable nút **Bắt đầu crawl** khi cả 3 ô đều trống, hiển thị số mục sẽ crawl (`Bắt đầu crawl (3 mục)`).

### 2. Màn hình Kho bài (`pages/library/LibraryPage.tsx`)
- **Tinh gọn giao diện:**
  - Thanh toolbar 1 dòng + hàng chip lọc nhanh (`Có media`, `≥ 10 bình luận`, `Yêu thích`).
  - Mỗi thẻ bài hiển thị rõ: ảnh/video preview gọn, số like/cmt, và **Badge "Đang có nháp"** (nếu `post.code` có trong `projectsList`, bấm vào mở thẳng bản nháp ở tab Duyệt AI).
- **Tính năng thêm:**
  - Nút **"+ Dán bài thô"** ngay trên thanh toolbar (mở `RawInputDialog` dùng chung với `ReviewPage`).
  - **Sticky Bulk Action Bar** hiện ở đáy màn hình khi tick chọn ≥ 1 bài: `Tạo Timeline (N)`, `Gắn sao`, `Xóa đã chọn`, `Bỏ chọn`.
  - **Modal Chi tiết bài (`PostDetailDialog`)**:
    - Cho phép bấm mở link bài gốc Threads ở tab mới (`https://www.threads.com/@{username}/post/{code}`).
    - Cho phép tick chọn cụ thể các bình luận hay rồi bấm **Tạo Timeline thủ công** từ đúng các bình luận đó.

### 3. Màn hình Duyệt AI (`pages/review/ReviewPage.tsx`)
- **Sửa lỗi & Tinh gọn:**
  - **Xóa badge trùng** (`Có ảnh gốc` / `Có ảnh` chỉ giữ 1).
  - Bật **debounce auto-save 600ms** + hiển thị trạng thái nhỏ `Đã lưu ✓` / `Đang lưu...` trên thanh Sticky Action Bar.
  - Tách Sticky Action Bar gọn 2 cụm (Trái: Tên video + `138 từ` + `~46s` + BGM + công tắc Ducking/Card trắng; Phải: `Kiểm tra nhịp`, `Pre-Export`, CTA chính `Tạo TTS & Xuất`).
- **Tính năng thêm:**
  - **Xem trước thẻ trực tiếp (Card Preview)** trên từng `SceneCard`: nút icon mắt gọi `POST /api/card` hiển thị ảnh thẻ PNG thực tế trong Popover/Dialog nhỏ (biết ngay bố cục, xuống dòng, ảnh có đẹp không).
  - **Toggle "Hiện ảnh gốc"** trên các cảnh có `image_path` (lưu tạm `hidden_image_path` hoặc toggle bật/tắt để không mất ảnh nếu đổi ý).
  - **Nút "+ Thêm cảnh mới"** ở cuối danh sách & nút **Nhân bản cảnh** trên mỗi `SceneCard` (dễ dàng chèn câu Hook mở đầu hoặc CTA kêu gọi follow ở cuối).
  - **Nút "Nghe toàn bộ (Play All)"**: phát tuần tự TTS các cảnh từ đầu đến cuối kèm highlight cảnh đang đọc để duyệt nhịp cực nhanh.
  - **Nút "AI Dựng lại"** kèm ô ghi chú nhanh (vd: *"gắt hơn, bỏ bớt comment dài, dưới 45s"*) cho dự án có `post_codes[0]`.

### 4. Màn hình Pre-Export / Editor (`pages/editor/EditorPage.tsx`)
- **Tinh gọn bố cục:**
  - Khóa layout trong chiều cao màn hình desktop (`lg:h-[calc(100vh-4.5rem)]`) gồm 3 vùng không giật: Trái = Thư viện tài nguyên (có thể thu gọn), Giữa = Khung Preview 9:16 + Thanh điều khiển, Phải = Inspector, Đáy = Timeline.
- **Tính năng thêm:**
  - **Undo / Redo** (`Ctrl+Z` / `Ctrl+Shift+Z`) dùng `useUndoStack` + nút Undo/Redo trên toolbar.
  - **Phím tắt Editor** (tự bỏ qua khi đang focus trong `input`/`textarea`): `Space` (Phát/Dừng), `Delete` (Xóa item đang chọn), `←` / `→` (Tua ±1s), `Ctrl+D` (Nhân bản thẻ), kèm nút icon `?` mở Popover bảng phím tắt.
  - **Zoom Timeline**: nút `-`, `+`, `Fit` (tự tính `pps` vừa khít tổng thời lượng video).
  - Debounce auto-save 600ms + trạng thái `Đã lưu`.

### 5. Màn hình Video đã xuất (`pages/videos/VideosPage.tsx`)
- **Tinh gọn & Tính năng thêm:**
  - Thanh toolbar: ô tìm kiếm theo tiêu đề + lọc trạng thái (`Tất cả` | `Chưa hẹn lịch` | `Đã hẹn lịch` | `Quá hạn`) + đếm số lượng từng loại.
  - Trên mỗi `VideoCard`:
    - **Badge trạng thái lịch đăng** theo màu sắc rõ ràng (xám: Chưa hẹn, xanh: Đã hẹn, đỏ: Quá hạn).
    - Nút **Copy đường dẫn file** (1 click copy đường dẫn tuyệt đối hoặc folder để dán vào hộp thoại upload TikTok), nút **Tải về**, nút **Mở thư mục**, nút **Xóa** (dùng `ConfirmDialog`).
  - Trong Dialog xem video: hiện metadata (thời lượng, ngày tạo, lịch đăng, đường dẫn file).

### Tiêu chí nghiệm thu Phase 5
- Toàn bộ 5 màn hình luồng Threads hoạt động mượt, không còn lỗi trùng badge hay spam API khi gõ chữ.
- Kiểm tra thực tế các thao tác: Crawl có gợi ý từ khóa, Kho bài có bulk action & dán thô, Duyệt AI có Card Preview & Play All & Thêm cảnh, Editor có Undo/Redo & phím tắt, Video có lọc lịch & copy path.

---

## Phase 6: Nâng cấp Tài nguyên, Affiliate Studio & Kiểm thử Toàn diện

### 1. Màn hình Tài nguyên (`pages/catalog/AssetsCatalogPage.tsx`)
- **Tinh gọn & Tính năng thêm:**
  - **Dirty state indicator**: hiển thị chấm nổi bật trên nút `Lưu catalog` khi có chỉnh sửa chưa lưu (và nhắc xác nhận nếu bấm Quét lại khi chưa lưu).
  - **Bộ lọc nhanh theo chất lượng/trạng thái**: `Tất cả` | `Thiếu context` | `Nền thô (opaque_box)` | `Có tiếng`.
  - **Tab thứ 5: `Video nền (Backgrounds)`**: liệt kê toàn bộ video nền từ `materials.backgrounds` kèm thumbnail, thời lượng, nút xem trước video, nút **Upload video nền** và nút **Xóa**.
  - **Xem trước Video Meme**: bấm vào thumbnail Meme mở mini-player phát video trực tiếp (có nút tắt tiếng).
  - **Dùng `AudioPlayButton`** cho SFX và BGM (click lần 2 để dừng, hiển thị sóng/icon đang phát đúng dòng).
  - **Nút Upload nhanh** trên từng tab (Meme / SFX / BGM / Video nền) gọi `POST /api/materials/upload?kind=...` và nút **Xóa file** (có `ConfirmDialog`) gọi `DELETE /api/materials/{kind}/{path}`.

### 2. Màn hình Affiliate Studio (`pages/affiliate/AffiliatePage.tsx`)
- **Tinh gọn bố cục**:
  - Đổi từ layout chọn dropdown đơn điệu sang **2 cột: Sidebar sản phẩm (trái, 260px) + Không gian làm việc theo Stepper 3 bước (phải)**:
    - **Bước 1: Nguồn & Giá hôm nay** (kèm badge xanh/vàng báo đã xác nhận giá hay chưa).
    - **Bước 2: Kho B-roll (Vault)** (kèm bộ lọc trạng thái `Tất cả / Chờ duyệt / Đã duyệt / Tự quay`, đếm số clip đã duyệt sẵn sàng render).
    - **Bước 3: Kịch bản AI & Xuất video** (kèm kiểm tra risky claims, chọn layout preset, xem trước MP4 & Xuất).
  - Thanh Stepper ở đầu trang thể hiện rõ trạng thái hoàn thành của từng bước (✓ / !), bấm chuyển bước tức thì.
  - Thêm nút **Xóa sản phẩm** (có `ConfirmDialog`) trong Sidebar.

### 3. Kiểm thử Toàn diện & Dọn dẹp cuối (Final Verification)
- Chạy toàn bộ test Python:
  ```powershell
  uv run python -m unittest discover -s tests -v
  ```
- Kiểm tra isolation architecture & đảm bảo không có warning/exception nền.
- Typecheck & build Frontend production:
  ```powershell
  cd frontend
  npx tsc --noEmit
  npm run build
  ```
- Smoke test thực tế qua `TestClient` hoặc khởi động `uv run threads-crawler web` và kiểm tra:
  - `/` trả về HTML của `frontend/dist/index.html` (HTTP 200).
  - Các endpoint mới (`/api/materials/upload`, `DELETE /api/materials/...`, `DELETE /api/jobs/finished`, `/api/posts/bulk-delete`, `/api/keywords`) hoạt động đúng.
- Kiểm tra `git status` sạch sẽ, không còn file tạm/build artifact rác.

---

## Bảng tóm tắt Checkpoint cho Helium

| Phase | Trọng tâm | Lệnh kiểm tra bắt buộc |
| --- | --- | --- |
| **Phase 1** | Xóa 18 shim, xóa `threads_crawler/static/`, gộp `asset_crawlers`, dọn rác repo, gỡ `frontend/dist/` khỏi Git (giữ trên đĩa) | `uv run python -m unittest discover -s tests -q` |
| **Phase 2** | Fix race `WinError 32`, cache key color, API upload/delete materials, clear jobs, bulk posts | `uv run python -m unittest discover -s tests -q` (không còn traceback `warm-music`) |
| **Phase 3** | Tách `lib/api/*`, shared components (`ConfirmDialog`, `AudioPlayButton`), tách `EditorPage`/`ReviewPage`/`AffiliatePage` | `cd frontend && npx tsc --noEmit && npm run build` |
| **Phase 4** | Topbar Mode Switcher (`Threads` \| `Affiliate`), Job Center có log + toast CTA, Settings gọn | `cd frontend && npx tsc --noEmit && npm run build` |
| **Phase 5** | Nâng cấp UX & tính năng cho `Crawl`, `Kho bài`, `Duyệt AI`, `Pre-Export`, `Video` | `cd frontend && npx tsc --noEmit && npm run build` |
| **Phase 6** | Nâng cấp `Tài nguyên` (tab Video nền, preview video, upload/delete) + `Affiliate` Stepper + Full verification | Full `unittest` + `tsc --noEmit` + `npm run build` |
