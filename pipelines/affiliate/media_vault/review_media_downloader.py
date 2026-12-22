"""Review media downloader supporting images, direct MP4, and HLS (.m3u8) via FFmpeg."""

from __future__ import annotations

import logging
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Callable

import httpx
from PIL import Image

from core import NO_WINDOW, PROJECT_ROOT, media
from ..ingest.parser import load_product_source, save_product_source
from ..paths import get_product_paths
from .downloader import DownloadFailedError, DuplicateVideoError, download_reference_video
from .manifest import VaultVideoItem, load_manifest, save_manifest
from .state_machine import approve_video, set_selected_for_render, sha256_file

log = logging.getLogger(__name__)

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Referer": "https://www.tiktok.com/",
}
_HLS_RE = re.compile(r"\.m3u8(?:\?|$)|/hls/|playlist\.m3u8", re.IGNORECASE)
_MAX_VIDEO_BYTES = 150 * 1024 * 1024
_MAX_IMAGE_BYTES = 20 * 1024 * 1024


def _is_hls_url(url: str) -> bool:
    return bool(_HLS_RE.search(url or ""))


def _ffmpeg_headers_arg(headers: dict[str, str]) -> str:
    return "".join(f"{k}: {v}\r\n" for k, v in headers.items() if k and v)


def _download_hls_ffmpeg(url: str, dest_mp4: Path, *, headers: dict[str, str], timeout: int = 90) -> None:
    hdr_str = _ffmpeg_headers_arg(headers)
    copy_cmd = ["ffmpeg", "-y", "-v", "error"]
    if hdr_str:
        copy_cmd += ["-headers", hdr_str]
    copy_cmd += ["-i", url, "-c", "copy", "-bsf:a", "aac_adtstoasc", str(dest_mp4)]

    try:
        res = subprocess.run(
            copy_cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            creationflags=NO_WINDOW,
        )
    except subprocess.TimeoutExpired as e:
        raise DownloadFailedError(f"Tải stream HLS quá thời gian ({timeout}s)") from e
    except OSError as e:
        raise DownloadFailedError(f"Lỗi gọi FFmpeg: {e}") from e

    if res.returncode == 0 and dest_mp4.is_file() and dest_mp4.stat().st_size > 1024:
        return

    # Fallback re-encode if stream copy fails (e.g., unusual codecs/container)
    re_cmd = ["ffmpeg", "-y", "-v", "error"]
    if hdr_str:
        re_cmd += ["-headers", hdr_str]
    re_cmd += [
        "-i", url,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
        "-c:a", "aac", "-movflags", "+faststart",
        str(dest_mp4),
    ]
    try:
        res2 = subprocess.run(
            re_cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=timeout,
            creationflags=NO_WINDOW,
        )
    except subprocess.TimeoutExpired as e:
        raise DownloadFailedError(f"Tải/chuyển mã HLS quá thời gian ({timeout}s)") from e
    except OSError as e:
        raise DownloadFailedError(f"Lỗi gọi FFmpeg: {e}") from e

    if res2.returncode != 0 or not dest_mp4.is_file() or dest_mp4.stat().st_size <= 1024:
        err = (res2.stderr or res.stderr or "").strip()[-500:]
        raise DownloadFailedError(f"Không tải được stream HLS (.m3u8): {err}")


def _stream_download_to_file(
    url: str,
    dest: Path,
    *,
    headers: dict[str, str],
    max_bytes: int,
    timeout: int = 60,
) -> str:
    """Download URL via httpx streaming; return response content-type (lowercase)."""
    total = 0
    with httpx.Client(follow_redirects=True, timeout=timeout, headers=headers) as client:
        with client.stream("GET", url) as resp:
            resp.raise_for_status()
            ctype = (resp.headers.get("content-type") or "").lower()
            with dest.open("wb") as f:
                for chunk in resp.iter_bytes(chunk_size=65536):
                    total += len(chunk)
                    if total > max_bytes:
                        raise DownloadFailedError("File tải về vượt quá giới hạn dung lượng cho phép")
                    f.write(chunk)
    return ctype


def _normalize_handle(raw: str) -> str:
    h = (raw or "").strip()
    if h and not h.startswith("@") and " " not in h:
        h = f"@{h}"
    return h[:80]


def _mark_source_downloaded(
    product_id: str,
    media_url: str,
    vault_id: str,
    *,
    review_id: str | None = None,
    base_dir: Path | None = None,
) -> None:
    try:
        src = load_product_source(product_id, base_dir=base_dir)
        if not src or not src.structured_reviews:
            return
        changed = False
        for rev in src.structured_reviews:
            if review_id and rev.review_id != review_id:
                continue
            for m in rev.media:
                if m.url == media_url and m.downloaded_id != vault_id:
                    m.downloaded_id = vault_id
                    changed = True
        if changed:
            save_product_source(src, base_dir=base_dir)
    except Exception:
        log.debug("Không cập nhật được downloaded_id trong product_source.json", exc_info=True)


def download_review_video(
    product_id: str,
    url: str,
    *,
    reviewer_handle: str = "",
    review_text: str = "",
    review_id: str | None = None,
    rating: int | None = None,
    headers: dict[str, str] | None = None,
    timeout: int = 90,
    base_dir: Path | None = None,
) -> VaultVideoItem:
    """Download a review video (direct MP4, HLS .m3u8 via FFmpeg, or yt-dlp fallback) into reference_pending/."""
    clean_url = (url or "").strip()
    if not clean_url.startswith(("http://", "https://")):
        raise ValueError("URL video review không hợp lệ (cần bắt đầu bằng http:// hoặc https://)")

    req_headers = {**DEFAULT_HEADERS, **(headers or {})}
    paths = get_product_paths(product_id, base_dir=base_dir)
    paths.ensure_dirs()
    manifest = load_manifest(paths.manifest_json, paths.product_id)

    tmp_root = PROJECT_ROOT / ".cache" / "tmp"
    tmp_root.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="aff_rev_vid_", dir=tmp_root) as tmpdir:
        tmp_vid = Path(tmpdir) / "review.mp4"
        if _is_hls_url(clean_url):
            _download_hls_ffmpeg(clean_url, tmp_vid, headers=req_headers, timeout=timeout)
        else:
            try:
                ctype = _stream_download_to_file(
                    clean_url,
                    tmp_vid,
                    headers=req_headers,
                    max_bytes=_MAX_VIDEO_BYTES,
                    timeout=min(timeout, 60),
                )
            except Exception as exc:
                # Fallback to yt-dlp for video page URLs
                item = download_reference_video(product_id, clean_url, timeout=timeout, base_dir=base_dir)
                item.source_type = "shop_review"
                item.creator_handle = _normalize_handle(reviewer_handle) or item.creator_handle
                item.review_id = review_id
                item.review_text = (review_text or "").strip()[:500]
                item.review_rating = rating
                if review_text and not item.caption:
                    item.caption = review_text.strip()[:300]
                manifest = load_manifest(paths.manifest_json, paths.product_id)
                for i, cur in enumerate(manifest.items):
                    if cur.video_id == item.video_id:
                        manifest.items[i] = item
                        break
                save_manifest(manifest, paths.manifest_json)
                _mark_source_downloaded(product_id, clean_url, item.video_id, review_id=review_id, base_dir=base_dir)
                return item

            if "mpegurl" in ctype:
                _download_hls_ffmpeg(clean_url, tmp_vid, headers=req_headers, timeout=timeout)
            elif "text/html" in ctype:
                raise DownloadFailedError("URL trả về HTML thay vì video trực tiếp")

        if not tmp_vid.is_file() or tmp_vid.stat().st_size < 1024:
            raise DownloadFailedError("Video review tải về rỗng hoặc quá nhỏ")

        digest = sha256_file(tmp_vid)
        for existing in manifest.items:
            if existing.sha256_hash == digest:
                _mark_source_downloaded(product_id, clean_url, existing.video_id, review_id=review_id, base_dir=base_dir)
                raise DuplicateVideoError(f"Video review đã tồn tại trong vault ({existing.video_id})")

        vid_id = f"revv_{digest[:10]}"
        probed = media.probe(tmp_vid)
        dur = round(float(probed.get("duration") or 0.0), 2)
        width = int(probed.get("width") or 0)
        height = int(probed.get("height") or 0)

        dest_vid = paths.reference_pending_dir / f"{vid_id}.mp4"
        shutil.move(str(tmp_vid), str(dest_vid))

        dest_thumb = paths.reference_pending_dir / f"{vid_id}.jpg"
        try:
            media.extract_frame(dest_vid, min(0.5, dur * 0.3 if dur > 0 else 0.2), dest_thumb)
            thumb_rel = f"reference_pending/{dest_thumb.name}"
        except Exception:
            thumb_rel = None

        clean_review = (review_text or "").strip()[:500]
        item = VaultVideoItem(
            video_id=vid_id,
            source_type="shop_review",
            source_url=clean_url,
            creator_handle=_normalize_handle(reviewer_handle),
            caption=clean_review[:300],
            duration=dur,
            width=width,
            height=height,
            sha256_hash=digest,
            status="pending",
            file_rel_path=f"reference_pending/{dest_vid.name}",
            thumb_rel_path=thumb_rel,
            mute_audio=True,
            media_type="video",
            review_id=review_id,
            review_text=clean_review,
            review_rating=rating,
            selected_for_render=True,
        )
        manifest.items.append(item)
        save_manifest(manifest, paths.manifest_json)
        _mark_source_downloaded(product_id, clean_url, vid_id, review_id=review_id, base_dir=base_dir)
        return item


def download_review_image(
    product_id: str,
    url: str,
    *,
    reviewer_handle: str = "",
    review_text: str = "",
    review_id: str | None = None,
    rating: int | None = None,
    headers: dict[str, str] | None = None,
    timeout: int = 30,
    base_dir: Path | None = None,
) -> VaultVideoItem:
    """Download a review image, validate/normalize via Pillow, and save into media/review_images/."""
    clean_url = (url or "").strip()
    if not clean_url.startswith(("http://", "https://")):
        raise ValueError("URL ảnh review không hợp lệ (cần bắt đầu bằng http:// hoặc https://)")

    req_headers = {**DEFAULT_HEADERS, **(headers or {})}
    paths = get_product_paths(product_id, base_dir=base_dir)
    paths.ensure_dirs()
    manifest = load_manifest(paths.manifest_json, paths.product_id)

    tmp_root = PROJECT_ROOT / ".cache" / "tmp"
    tmp_root.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="aff_rev_img_", dir=tmp_root) as tmpdir:
        raw_path = Path(tmpdir) / "raw.bin"
        try:
            ctype = _stream_download_to_file(
                clean_url,
                raw_path,
                headers=req_headers,
                max_bytes=_MAX_IMAGE_BYTES,
                timeout=timeout,
            )
        except Exception as exc:
            raise DownloadFailedError(f"Không tải được ảnh review: {exc}") from exc

        if "text/html" in ctype:
            raise DownloadFailedError("URL trả về HTML thay vì ảnh")

        try:
            with Image.open(raw_path) as im:
                im.load()
                rgb = im.convert("RGB")
                width, height = rgb.size
                norm_path = Path(tmpdir) / "norm.jpg"
                rgb.save(norm_path, format="JPEG", quality=92)
        except Exception as exc:
            raise DownloadFailedError(f"File tải về không phải ảnh hợp lệ: {exc}") from exc

        digest = sha256_file(norm_path)
        for existing in manifest.items:
            if existing.sha256_hash == digest:
                _mark_source_downloaded(product_id, clean_url, existing.video_id, review_id=review_id, base_dir=base_dir)
                raise DuplicateVideoError(f"Ảnh review đã tồn tại trong vault ({existing.video_id})")

        img_id = f"revi_{digest[:10]}"
        dest_img = paths.review_images_dir / f"{img_id}.jpg"
        shutil.move(str(norm_path), str(dest_img))

        clean_review = (review_text or "").strip()[:500]
        rel = f"review_images/{dest_img.name}"
        item = VaultVideoItem(
            video_id=img_id,
            source_type="shop_review",
            source_url=clean_url,
            creator_handle=_normalize_handle(reviewer_handle),
            caption=clean_review[:300],
            duration=0.0,
            width=width,
            height=height,
            sha256_hash=digest,
            status="pending",
            file_rel_path=rel,
            thumb_rel_path=rel,
            mute_audio=True,
            media_type="image",
            review_id=review_id,
            review_text=clean_review,
            review_rating=rating,
            selected_for_render=True,
        )
        manifest.items.append(item)
        save_manifest(manifest, paths.manifest_json)
        _mark_source_downloaded(product_id, clean_url, img_id, review_id=review_id, base_dir=base_dir)
        return item


def import_review_media_batch(
    product_id: str,
    items: list[dict[str, Any]],
    *,
    base_dir: Path | None = None,
) -> dict[str, Any]:
    """Download multiple selected review media items (video or image)."""
    imported: list[VaultVideoItem] = []
    skipped: list[dict[str, str]] = []
    errors: list[dict[str, str]] = []

    for entry in items:
        url = str(entry.get("media_url") or entry.get("url") or "").strip()
        mtype = "video" if str(entry.get("media_type") or "").lower() == "video" else "image"
        handle = str(entry.get("reviewer_handle") or entry.get("reviewer_name") or "").strip()
        rtext = str(entry.get("review_text") or "").strip()
        rid = str(entry.get("review_id") or "").strip() or None
        rating_raw = entry.get("rating")
        rating = int(rating_raw) if isinstance(rating_raw, (int, float)) else None
        if not url:
            errors.append({"url": "", "error": "Thiếu URL media"})
            continue
        try:
            if mtype == "video":
                saved = download_review_video(
                    product_id,
                    url,
                    reviewer_handle=handle,
                    review_text=rtext,
                    review_id=rid,
                    rating=rating,
                    base_dir=base_dir,
                )
            else:
                saved = download_review_image(
                    product_id,
                    url,
                    reviewer_handle=handle,
                    review_text=rtext,
                    review_id=rid,
                    rating=rating,
                    base_dir=base_dir,
                )
            imported.append(saved)
        except DuplicateVideoError as e:
            skipped.append({"url": url, "reason": str(e)})
        except Exception as e:
            errors.append({"url": url, "error": str(e)})

    return {
        "imported": imported,
        "skipped": skipped,
        "errors": errors,
    }


def download_selected_review_media(
    product_id: str,
    media_ids: list[str],
    *,
    select_as_broll: bool = True,
    permission_noted: bool = False,
    base_dir: Path | None = None,
    on_progress: Callable[[float, str], None] = lambda f, m: None,
) -> dict[str, Any]:
    """Download selected review_media items from ProductSource and register them into Vault/B-roll."""
    src = load_product_source(product_id, base_dir=base_dir)
    if not src:
        raise ValueError(f"Không tìm thấy dữ liệu nguồn cho sản phẩm '{product_id}'")

    wanted = {m.strip() for m in media_ids if m and m.strip()}
    targets = [m for m in src.review_media if m.id in wanted]
    if not targets:
        raise ValueError("Không tìm thấy media nào khớp với media_ids đã chọn")

    paths = get_product_paths(product_id, base_dir=base_dir)
    downloaded: list[dict[str, Any]] = []
    failed: list[dict[str, str]] = []
    total = len(targets)

    for idx, rm in enumerate(targets, start=1):
        on_progress(
            (idx - 1) / total,
            f"Đang tải media {idx}/{total} ({rm.media_type}): {rm.author_name or rm.author_handle or rm.id}",
        )
        handle = rm.author_handle or rm.author_name
        try:
            vault_item: VaultVideoItem | None = None
            try:
                if rm.media_type == "video":
                    vault_item = download_review_video(
                        product_id,
                        rm.source_url,
                        reviewer_handle=handle,
                        review_text=rm.review_text,
                        review_id=rm.review_id or None,
                        rating=rm.rating,
                        base_dir=base_dir,
                    )
                else:
                    vault_item = download_review_image(
                        product_id,
                        rm.source_url,
                        reviewer_handle=handle,
                        review_text=rm.review_text,
                        review_id=rm.review_id or None,
                        rating=rm.rating,
                        base_dir=base_dir,
                    )
            except DuplicateVideoError:
                # Already downloaded into Vault — locate existing item to link/promote
                manifest = load_manifest(paths.manifest_json, paths.product_id)
                vault_item = next(
                    (
                        x
                        for x in manifest.items
                        if x.source_url == rm.source_url or (rm.vault_video_id and x.video_id == rm.vault_video_id)
                    ),
                    None,
                )
                if vault_item is None:
                    raise

            # Promote video directly into approved_broll/ when user ticks "Tải & Chọn làm nền B-roll"
            if rm.media_type == "video" and select_as_broll:
                note = (
                    f"Đã ghi nhận xin phép ({handle})" if permission_noted and handle
                    else "Đã ghi nhận xin phép" if permission_noted
                    else f"Chọn từ review {handle}".strip()
                )
                vault_item = approve_video(
                    product_id,
                    vault_item.video_id,
                    permission_note=note,
                    base_dir=base_dir,
                )
                vault_item = set_selected_for_render(product_id, vault_item.video_id, True, base_dir=base_dir)
            elif rm.media_type == "video" and not select_as_broll:
                vault_item = set_selected_for_render(product_id, vault_item.video_id, False, base_dir=base_dir)

            # Reload fresh product_source because download_* may have updated structured_reviews
            src_cur = load_product_source(product_id, base_dir=base_dir) or src
            for cur_rm in src_cur.review_media:
                if cur_rm.id == rm.id:
                    cur_rm.local_path = vault_item.file_rel_path
                    cur_rm.vault_video_id = vault_item.video_id
                    cur_rm.status = "downloaded"
                    cur_rm.error = ""
                    if rm.media_type == "video":
                        cur_rm.selected_as_broll = bool(select_as_broll)
                    if permission_noted:
                        cur_rm.permission_noted = True
                    break
            save_product_source(src_cur, base_dir=base_dir)
            downloaded.append({"id": rm.id, "vault_video_id": vault_item.video_id, "local_path": vault_item.file_rel_path})
        except Exception as exc:
            src_cur = load_product_source(product_id, base_dir=base_dir) or src
            for cur_rm in src_cur.review_media:
                if cur_rm.id == rm.id:
                    cur_rm.status = "failed"
                    cur_rm.error = str(exc)[:300]
                    break
            save_product_source(src_cur, base_dir=base_dir)
            failed.append({"id": rm.id, "error": str(exc)})

    on_progress(1.0, f"Hoàn tất: tải {len(downloaded)}/{total} media ({len(failed)} lỗi).")
    return {
        "product_id": product_id,
        "downloaded": downloaded,
        "failed": failed,
    }
