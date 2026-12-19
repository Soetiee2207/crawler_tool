"""Quản lý dung lượng, tự động dọn cache tạm khi khởi động và giữ dữ liệu trong PROJECT_ROOT."""

from __future__ import annotations

import logging
import shutil
import time
from pathlib import Path

from . import PROJECT_ROOT

log = logging.getLogger(__name__)

CACHE_DIR = PROJECT_ROOT / ".cache"
RENDER_CACHE_DIR = CACHE_DIR / "render"
TMP_CACHE_DIR = CACHE_DIR / "tmp"
PREVIEW_CACHE_DIR = CACHE_DIR / "preview"
TTS_CACHE_DIR = CACHE_DIR / "tts"
THUMBS_CACHE_DIR = CACHE_DIR / "thumbs"
HF_CACHE_DIR = CACHE_DIR / "hf"

MAX_PREVIEW_AGE_SEC = 3 * 24 * 3600  # 3 ngày
MAX_TTS_BYTES = 300 * 1024 * 1024  # 300 MB


def _dir_size(path: Path) -> int:
    if not path.exists():
        return 0
    if path.is_file():
        return path.stat().st_size
    total = 0
    for f in path.rglob("*"):
        if f.is_file():
            try:
                total += f.stat().st_size
            except OSError:
                pass
    return total


def _fmt_bytes(num: int) -> str:
    val = float(num)
    for unit in ("B", "KB", "MB", "GB"):
        if val < 1024 or unit == "GB":
            return f"{val:.1f} {unit}" if unit != "B" else f"{int(val)} B"
        val /= 1024
    return f"{val:.1f} GB"


def auto_cleanup() -> dict:
    """Chạy lúc khởi động: dọn render/tmp mồ côi, preview cũ > 3 ngày, giới hạn TTS <= 300MB."""
    freed = 0
    now = time.time()

    for d in (RENDER_CACHE_DIR, TMP_CACHE_DIR):
        if d.exists():
            for child in d.iterdir():
                try:
                    freed += _dir_size(child)
                    if child.is_dir():
                        shutil.rmtree(child, ignore_errors=True)
                    else:
                        child.unlink(missing_ok=True)
                except OSError:
                    pass

    if PREVIEW_CACHE_DIR.exists():
        for f in PREVIEW_CACHE_DIR.glob("*.mp4"):
            try:
                if now - f.stat().st_mtime > MAX_PREVIEW_AGE_SEC:
                    sz = f.stat().st_size
                    f.unlink(missing_ok=True)
                    freed += sz
            except OSError:
                pass

    if TTS_CACHE_DIR.exists():
        wavs = []
        total_tts = 0
        for f in TTS_CACHE_DIR.glob("*.wav"):
            try:
                st = f.stat()
                total_tts += st.st_size
                wavs.append((max(st.st_atime, st.st_mtime), st.st_size, f))
            except OSError:
                pass
        if total_tts > MAX_TTS_BYTES:
            wavs.sort(key=lambda x: x[0])
            for _, sz, f in wavs:
                if total_tts <= MAX_TTS_BYTES:
                    break
                try:
                    f.unlink(missing_ok=True)
                    total_tts -= sz
                    freed += sz
                except OSError:
                    pass

    if freed:
        log.info("Auto cleanup đã giải phóng %s cache tạm", _fmt_bytes(freed))
    return {"freed_bytes": freed, "freed_label": _fmt_bytes(freed)}


def storage_stats(data_dir: Path) -> dict:
    """Thống kê dung lượng thực tế trong thư mục dự án."""
    data_dir = data_dir.resolve()
    videos_b = _dir_size(data_dir / "videos")
    media_b = _dir_size(data_dir / "media")
    db_b = sum(_dir_size(p) for p in data_dir.glob("*.db")) if data_dir.exists() else 0
    tts_b = _dir_size(TTS_CACHE_DIR)
    preview_b = _dir_size(PREVIEW_CACHE_DIR)
    thumbs_b = _dir_size(THUMBS_CACHE_DIR)
    render_b = _dir_size(RENDER_CACHE_DIR) + _dir_size(TMP_CACHE_DIR)
    temp_cache_b = tts_b + preview_b + thumbs_b + render_b
    hf_b = _dir_size(HF_CACHE_DIR)
    return {
        "project_root": str(PROJECT_ROOT),
        "data_dir": str(data_dir),
        "videos_bytes": videos_b,
        "videos_label": _fmt_bytes(videos_b),
        "library_bytes": media_b + db_b,
        "library_label": _fmt_bytes(media_b + db_b),
        "cache_temp_bytes": temp_cache_b,
        "cache_temp_label": _fmt_bytes(temp_cache_b),
        "hf_model_bytes": hf_b,
        "hf_model_label": _fmt_bytes(hf_b),
        "total_bytes": videos_b + media_b + db_b + temp_cache_b + hf_b,
        "total_label": _fmt_bytes(videos_b + media_b + db_b + temp_cache_b + hf_b),
    }


def clean_temp_cache() -> dict:
    """Xóa sạch cache tạm (TTS, preview, thumbs, render, tmp), giữ nguyên model HF và dữ liệu người dùng."""
    freed = 0
    for d in (RENDER_CACHE_DIR, TMP_CACHE_DIR, PREVIEW_CACHE_DIR, TTS_CACHE_DIR, THUMBS_CACHE_DIR):
        if d.exists():
            freed += _dir_size(d)
            shutil.rmtree(d, ignore_errors=True)
            d.mkdir(parents=True, exist_ok=True)
    return {"freed_bytes": freed, "freed_label": _fmt_bytes(freed)}
