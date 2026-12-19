"""Decoupled subprocess video downloader (yt-dlp) for Affiliate reference_pending vault."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from core import NO_WINDOW, PROJECT_ROOT, media
from ..paths import get_product_paths
from .manifest import VaultVideoItem, load_manifest, save_manifest
from .state_machine import sha256_file


class YtDlpNotInstalledError(RuntimeError):
    """Raised when yt-dlp is missing from environment."""


class DownloadFailedError(RuntimeError):
    """Raised when yt-dlp fails, times out, or produces an invalid video."""


class DuplicateVideoError(ValueError):
    """Raised when sha256 or video_id already exists in product vault."""


def _find_ytdlp_cmd() -> list[str]:
    scripts_exe = Path(sys.executable).with_name("yt-dlp.exe" if sys.platform == "win32" else "yt-dlp")
    if scripts_exe.is_file():
        return [str(scripts_exe)]
    which_bin = shutil.which("yt-dlp")
    if which_bin:
        return [which_bin]
    # Fallback check for module availability
    probe_mod = subprocess.run(
        [sys.executable, "-c", "import yt_dlp"],
        capture_output=True,
        creationflags=NO_WINDOW,
    )
    if probe_mod.returncode == 0:
        return [sys.executable, "-m", "yt_dlp"]
    raise YtDlpNotInstalledError(
        "Chưa cài `yt-dlp`. Chạy `uv pip install -r requirements-affiliate.txt` để bật tải video tham khảo."
    )


def _run_ytdlp(cmd: list[str], timeout: int) -> subprocess.CompletedProcess:
    return subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        creationflags=NO_WINDOW,
    )


def _extract_creator_from_url(url: str) -> str:
    m = re.search(r"/@([A-Za-z0-9_.]+)", url)
    return f"@{m.group(1)}" if m else ""


def download_reference_video(
    product_id: str,
    url: str,
    *,
    timeout: int = 60,
    base_dir: Path | None = None,
) -> VaultVideoItem:
    """Download public reference video into reference_pending/ via isolated yt-dlp subprocess."""
    clean_url = (url or "").strip()
    if not clean_url.startswith(("http://", "https://")):
        raise ValueError("URL video không hợp lệ (phải bắt đầu bằng http:// hoặc https://)")

    base_cmd = _find_ytdlp_cmd()
    paths = get_product_paths(product_id, base_dir=base_dir)
    paths.ensure_dirs()
    manifest = load_manifest(paths.manifest_json, paths.product_id)

    tmp_root = PROJECT_ROOT / ".cache" / "tmp"
    tmp_root.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="aff_dl_", dir=tmp_root) as tmpdir:
        tmp_dir = Path(tmpdir)
        out_tmpl = str(tmp_dir / "%(id)s.%(ext)s")
        cmd = base_cmd + [
            "--no-playlist",
            "--no-warnings",
            "--write-info-json",
            "-f", "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b",
            "--merge-output-format", "mp4",
            "-o", out_tmpl,
            clean_url,
        ]
        try:
            res = _run_ytdlp(cmd, timeout=timeout)
        except subprocess.TimeoutExpired as e:
            raise DownloadFailedError(f"Tải video quá thời gian ({timeout}s)") from e
        except OSError as e:
            raise DownloadFailedError(f"Lỗi gọi yt-dlp: {e}") from e

        if res.returncode != 0:
            err = (res.stderr or res.stdout or "").strip()[-600:]
            raise DownloadFailedError(f"Không tải được video: {err}")

        mp4s = [p for p in tmp_dir.iterdir() if p.is_file() and p.suffix.lower() in {".mp4", ".mov", ".webm", ".mkv"}]
        if not mp4s:
            raise DownloadFailedError("yt-dlp chạy xong nhưng không thấy file video đầu ra")
        dl_video = mp4s[0]

        info_json_path = next((p for p in tmp_dir.glob("*.info.json")), None)
        meta = {}
        if info_json_path and info_json_path.is_file():
            try:
                meta = json.loads(info_json_path.read_text(encoding="utf-8"))
            except ValueError:
                meta = {}

        digest = sha256_file(dl_video)
        raw_id = re.sub(r"[^a-zA-Z0-9_-]+", "", str(meta.get("id") or ""))[:40]
        vid_id = f"ref_{raw_id}" if raw_id else f"ref_{digest[:10]}"

        for existing in manifest.items:
            if existing.sha256_hash == digest or existing.video_id == vid_id:
                raise DuplicateVideoError(f"Video đã tồn tại trong vault ({existing.video_id})")

        probed = media.probe(dl_video)
        dur = round(float(probed.get("duration") or meta.get("duration") or 0.0), 2)
        width = int(probed.get("width") or meta.get("width") or 0)
        height = int(probed.get("height") or meta.get("height") or 0)

        ext = dl_video.suffix.lower() or ".mp4"
        dest_vid = paths.reference_pending_dir / f"{vid_id}{ext}"
        shutil.move(str(dl_video), str(dest_vid))

        dest_thumb = paths.reference_pending_dir / f"{vid_id}.jpg"
        try:
            media.extract_frame(dest_vid, min(0.5, dur * 0.3), dest_thumb)
            thumb_rel = f"reference_pending/{dest_thumb.name}"
        except Exception:
            thumb_rel = None

        creator = str(meta.get("uploader_id") or meta.get("uploader") or meta.get("channel") or "").strip()
        if creator and not creator.startswith("@"):
            creator = f"@{creator}"
        if not creator:
            creator = _extract_creator_from_url(clean_url)

        caption = str(meta.get("title") or meta.get("description") or "").strip()[:300]

        item = VaultVideoItem(
            video_id=vid_id,
            source_type="crawled",
            source_url=clean_url,
            creator_handle=creator,
            caption=caption,
            duration=dur,
            width=width,
            height=height,
            sha256_hash=digest,
            status="pending",
            file_rel_path=f"reference_pending/{dest_vid.name}",
            thumb_rel_path=thumb_rel,
            mute_audio=True,
        )
        manifest.items.append(item)
        save_manifest(manifest, paths.manifest_json)
        return item
