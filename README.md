# Threads → TikTok

Pipeline **Threads → video TikTok**: crawl bài viết Threads theo link bài hoặc tài khoản (kèm bình luận và ảnh/video), rồi dựng video dọc 9:16 với giọng đọc tiếng Việt [VieNeu-TTS](https://github.com/Soetiee2207/VieNeu-TTS), video nền, nhạc nền, meme phông xanh và hiệu ứng âm thanh (SFX).

---

## 1. Yêu cầu hệ thống & Cài đặt (Windows)

Cần cài sẵn `uv` và `ffmpeg` (có trong `PATH`).

```powershell
# 1. Cài môi trường Python 3.12 và các thư viện (.venv)
uv sync

# 2. Cài trình duyệt Chromium cho Playwright (dùng để crawl Threads)
uv run playwright install chromium
```

> **Lưu ý trên Windows:** Dự án đã tích hợp sẵn `msvc-runtime` trong `pyproject.toml` nên `onnxruntime` / VieNeu-TTS chạy trực tiếp mà không cần cài thêm Visual C++ Redistributable thủ công. Lần đầu tạo giọng đọc sẽ tự tải model VieNeu-TTS (~500MB) vào `.cache/hf/`.

---

## 2. Khởi động nhanh hàng ngày

- **Cách 1 (1-click):** Nháy đúp file `start.bat` ở thư mục gốc. App sẽ khởi động server và tự mở trình duyệt tại `http://127.0.0.1:8000`.
- **Cách 2 (Terminal):**
  ```powershell
  uv run threads-crawler web
  ```
  Nếu cổng `8000` đang bận, chạy với cổng khác:
  ```powershell
  uv run threads-crawler web --port 8080
  ```

---

## 3. Đăng nhập Threads lần đầu (khuyến nghị)

Một số bài viết/bình luận hoặc tài khoản trên Threads yêu cầu đăng nhập để xem đầy đủ. Chạy lệnh sau **1 lần**:

```powershell
uv run threads-crawler login
```

1. Cửa sổ Chromium sẽ mở trang đăng nhập Threads.
2. Đăng nhập bằng **tài khoản phụ** (tránh dùng tài khoản chính).
3. Quay lại cửa sổ terminal và nhấn **Enter** để lưu phiên vào `.browser_profile/`.

---

## 4. Chuẩn bị tài nguyên (`materials/`)

Cấu trúc thư mục tài nguyên (đã được tạo sẵn):

```text
materials/
├── background_videos/          # Video nền (.mp4/.mov/.mkv/.webm), ngang hay dọc đều tự cắt 9:16
├── background_musics/
│   └── <nhóm>/                 # Nhạc nền (.mp3/.wav/.m4a), thư mục con = nhóm (vd: funny, sadness...)
├── meme_video/
│   ├── <nhóm>/                 # Meme (.mp4/.mov/.webm/.gif), phông xanh/xanh dương tự tách nền
│   └── video_của_tôi/          # Clip bạn tự tải lên qua nút "🎞 Thêm video của tôi" trong Trình dựng
└── sfx/
    └── <nhóm>/                 # Hiệu ứng âm thanh ngắn (.mp3/.wav/.m4a/.ogg)
```

### Tải nhanh meme & SFX bằng dòng lệnh

```powershell
uv run threads-crawler greenscreen -n 50            # tải meme phông xanh (tự phân loại cảm xúc)
uv run threads-crawler greenscreen -c "cười" -n 20  # chỉ tải meme thuộc nhóm cảm xúc cụ thể
uv run threads-crawler memes -n 50                  # tải meme từ vlipsy.com
uv run threads-crawler sfx -n 100                   # tải hiệu ứng âm thanh ngắn từ myinstants.com
```

> **Quan trọng:** Để xuất được video, bắt buộc phải có ít nhất **1 file video nền** trong `materials/background_videos/`.

---

## 5. Cài đặt Watermark, Giọng đọc & GPU NVENC

Bấm nút **⚙️ Cài đặt** trên thanh trên cùng (hoặc sửa trực tiếp file `config.json` ở thư mục gốc):

- **Watermark mặc định:** Nhập tên kênh của bạn (vd `@kenh_cua_ban`), hoặc **để trống để tắt hoàn toàn**. Có thể ghi đè riêng từng video trong bảng *Cài đặt video* của Trình dựng.
- **Giọng đọc VieNeu-TTS:** Mặc định `Chuẩn (fp32)`. Nếu muốn tạo giọng nhanh hơn, chuyển sang `Nhanh (int8)` trong *Cài đặt video*.
- **Bộ mã hóa xuất video (`encoder`):**
  - `auto` (khuyến nghị): Tự động dùng GPU NVIDIA NVENC (`h264_nvenc`) nếu tương thích; nếu không sẽ tự động dùng CPU (`libx264`).
  - **Lưu ý với FFmpeg 9.1 + RTX 4050:** FFmpeg 9.1 yêu cầu driver NVIDIA từ bản **610.00+** cho `h264_nvenc` (NVENC API 13.1). Nếu máy đang dùng driver cũ hơn (vd `566.26`), hệ thống sẽ tự động dùng CPU `libx264` an toàn mà không bị lỗi; nếu muốn bật tăng tốc GPU NVENC, chỉ cần cập nhật NVIDIA Driver bản mới hơn.

---

## 6. Luồng sử dụng 4 tab chính

1. **Crawl:** Dán link bài Threads cụ thể hoặc nhập `@username` / quản lý **Tài khoản nguồn** để crawl định kỳ.
2. **Kho bài:** Lọc theo nguồn, tìm kiếm, sắp xếp (`Đang hot`, `Nhiều like nhất`...), gắn sao ★ **Yêu thích**, tick chọn một hoặc nhiều bài rồi bấm **🎬 Tạo video mới** (hoặc **➕ Thêm vào video đang làm**).
3. **Tạo video (Trình dựng):**
   - Cột trái: bật/tắt bình luận, đổi thứ tự bài viết, dựng lại thẻ.
   - Giữa: khung xem trước 9:16 (kéo thẻ để dời, lăn chuột hoặc kéo góc để phóng to/thu nhỏ, bấm `✂ Cắt thẻ` để cắt bớt mép).
   - Phải: chỉnh chữ hiển thị, lời đọc, giọng đọc từng thẻ, thời gian giữ thẻ, nhạc nền, video nền, giờ hẹn đăng.
   - Dưới cùng: Timeline 6 hàng (`Chữ`, `Thẻ + giọng`, `Meme`, `SFX`, `Nhạc`, `Nền`) + thư viện Meme / SFX / Nhạc.
   - Phím tắt: `Space` (phát/dừng), `Delete` (xóa mục đang chọn), `Ctrl+D` (nhân bản thẻ), `Ctrl+Z` (hoàn tác), `←`/`→` (tua 1 giây).
4. **Video đã xuất:** Xem lại video, đổi giờ hẹn đăng (tự chuyển vào thư mục `data/videos/<YYYY-MM-DD>/`), mở thư mục chứa file, copy đường dẫn hoặc xóa.

---

## 7. Các lệnh CLI hữu ích khác

```powershell
uv run threads-crawler search "sếp mình" "#congso" -n 30 -r 10 --min-likes 100
uv run threads-crawler sources -n 10        # crawl bài mới từ mọi tài khoản nguồn
uv run threads-crawler export -o data/export.json
uv run threads-crawler mark-used <code> [<code> ...]
```

---

## 8. Xử lý lỗi thường gặp

| Hiện tượng | Nguyên nhân & Cách khắc phục |
| --- | --- |
| `Address already in use` / không mở được cổng `8000` | Đã có một cửa sổ `threads-crawler web` khác đang chạy hoặc app khác chiếm cổng `8000`. Tắt cửa sổ cũ hoặc chạy `uv run threads-crawler web --port 8080`. |
| Crawl báo lỗi trình duyệt / thiếu Chromium | Chưa cài trình duyệt cho Playwright. Chạy: `uv run playwright install chromium`. |
| Crawl bị đẩy về `/login` hoặc thiếu bình luận | Threads yêu cầu đăng nhập. Chạy `uv run threads-crawler login` bằng tài khoản phụ rồi thử lại. |
| Lần đầu tạo giọng đọc chờ khoảng 30–60 giây | App đang tải model VieNeu-TTS (~500MB) về `.cache/hf/`. Các lần sau dùng cache nên rất nhanh. |
| Không bấm được **🎬 Xuất video** | Thiếu video nền trong `materials/background_videos/`. Hãy chép ít nhất 1 file `.mp4` vào thư mục này. |
| Cảnh báo `NVENC` không khả dụng trong ⚙️ Cài đặt | Driver NVIDIA hiện tại cũ hơn mức FFmpeg 9.1 yêu cầu (610.00+). App vẫn xuất bình thường bằng CPU (`libx264`), hoặc cập nhật NVIDIA Driver để dùng GPU. |

---

## Lưu ý sử dụng

- Scraping vi phạm điều khoản của Meta. Hãy crawl với tần suất vừa phải và dùng tài khoản phụ.
- Khi đăng lên TikTok, hãy ghi nguồn tác giả và thêm giá trị riêng (bình luận, giọng đọc).
