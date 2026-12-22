# Affiliate Studio — TikTok Shop Grabber (Chrome Extension MV3)

Extension nội bộ giúp gom thông tin sản phẩm, đánh giá thật và URL gốc của ảnh/video review khi bạn tự mở trang TikTok Shop trên trình duyệt thật (không dùng Playwright/bot, tránh lỗi `blob:` trên thẻ `<video>`).

## Cách cài đặt (Load unpacked)

1. Mở trình duyệt Chrome / Edge / Cốc Cốc và truy cập:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
2. Bật chế độ **Developer mode** (Chế độ dành cho nhà phát triển).
3. Bấm **Load unpacked** (Tải tiện ích đã giải nén).
4. Chọn thư mục: `extensions/tiktok_shop_grabber/`.

## Cách sử dụng

1. Chạy **Affiliate Studio** trên máy (`http://127.0.0.1:8000`).
2. Mở một trang sản phẩm TikTok Shop trên trình duyệt thật, sau đó **cuộn xuống phần Đánh giá** (và bấm xem thêm nếu cần) để extension tự động bắt JSON gốc của các review & video/ảnh đính kèm.
3. Bấm biểu tượng **TikTok Shop Grabber** trên thanh công cụ trình duyệt:
   - Kiểm tra nhanh tên sản phẩm, giá, số review, video và ảnh đã gom được.
   - Chọn cập nhật sản phẩm có sẵn hoặc để trống để tự tạo/khớp theo URL.
   - Bấm **Gửi sang Affiliate Studio**.
4. Mở tab **Affiliate → 2. Kho B-roll (Vault) → Media từ Review TikTok Shop** để xem nội dung review, tên người đánh giá, tick chọn và tải video làm nền B-roll.
