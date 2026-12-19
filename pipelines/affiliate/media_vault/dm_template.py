"""Ready-to-copy Vietnamese DM permission request templates."""

from __future__ import annotations


def generate_dm_template(creator_handle: str, source_url: str | None = None, product_name: str = "") -> str:
    handle = (creator_handle or "").strip()
    if handle and not handle.startswith("@"):
        handle = f"@{handle}"
    greet = f"Chào {handle}," if handle else "Chào bạn,"
    prod_part = f" về sản phẩm {product_name.strip()}" if product_name.strip() else ""
    url_part = f"\nLink clip gốc: {source_url.strip()}" if source_url and source_url.strip() else ""
    return (
        f"{greet} mình xem được clip review{prod_part} của bạn thấy quay góc sản phẩm rất rõ và chân thực.{url_part}\n"
        "Mình xin phép được trích lại khoảng 2–4 giây hình ảnh minh họa (tắt toàn bộ âm thanh gốc, "
        "không cắt mặt và giữ nguyên credit nguồn @ của bạn) trong video chia sẻ trải nghiệm.\n"
        "Nếu bạn đồng ý cho phép sử dụng, bạn nhắn lại giúp mình một câu nhé. Cảm ơn bạn nhiều!"
    )
