"""Permission & folder state machine for Affiliate media_vault."""

from __future__ import annotations

import hashlib
import shutil
from pathlib import Path

from core import media
from ..paths import ProductPaths, get_product_paths
from .manifest import VaultManifest, VaultVideoItem, load_manifest, now_iso, save_manifest

ALLOWED_TRANSITIONS: dict[str, set[str]] = {
    "pending": {"contacted", "approved", "rejected"},
    "contacted": {"approved", "rejected"},
    "approved": {"rejected", "pending"},
    "rejected": {"pending"},
    "self_shot": set(),
}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _find_item(manifest: VaultManifest, video_id: str) -> VaultVideoItem:
    for item in manifest.items:
        if item.video_id == video_id:
            return item
    raise KeyError(f"Không tìm thấy video '{video_id}' trong vault")


def _move_pair(paths: ProductPaths, item: VaultVideoItem, dest_dir: Path, rel_prefix: str) -> None:
    dest_dir.mkdir(parents=True, exist_ok=True)
    src_vid = (paths.media_dir / item.file_rel_path).resolve()
    if not src_vid.is_relative_to(paths.media_dir.resolve()):
        raise ValueError("Đường dẫn file video vượt ra ngoài media_dir")
    if src_vid.exists() and src_vid.parent != dest_dir.resolve():
        dst_vid = dest_dir / src_vid.name
        shutil.move(str(src_vid), str(dst_vid))
    item.file_rel_path = f"{rel_prefix}/{src_vid.name}"

    if item.thumb_rel_path:
        src_thumb = (paths.media_dir / item.thumb_rel_path).resolve()
        if src_thumb.is_relative_to(paths.media_dir.resolve()) and src_thumb.exists() and src_thumb.parent != dest_dir.resolve():
            dst_thumb = dest_dir / src_thumb.name
            shutil.move(str(src_thumb), str(dst_thumb))
        item.thumb_rel_path = f"{rel_prefix}/{src_thumb.name}"


def mark_contacted(product_id: str, video_id: str, *, base_dir: Path | None = None) -> VaultVideoItem:
    paths = get_product_paths(product_id, base_dir=base_dir)
    manifest = load_manifest(paths.manifest_json, paths.product_id)
    item = _find_item(manifest, video_id)
    if item.status == "self_shot":
        return item
    if "contacted" not in ALLOWED_TRANSITIONS.get(item.status, set()):
        raise ValueError(f"Không thể chuyển từ '{item.status}' sang 'contacted'")
    item.status = "contacted"
    item.contacted_at = now_iso()
    save_manifest(manifest, paths.manifest_json)
    return item


def approve_video(
    product_id: str,
    video_id: str,
    *,
    permission_note: str = "",
    trim_ranges: list[tuple[float, float]] | None = None,
    proof_src_path: Path | None = None,
    base_dir: Path | None = None,
) -> VaultVideoItem:
    paths = get_product_paths(product_id, base_dir=base_dir)
    paths.ensure_dirs()
    manifest = load_manifest(paths.manifest_json, paths.product_id)
    item = _find_item(manifest, video_id)
    if item.status != "self_shot" and item.status != "approved":
        if "approved" not in ALLOWED_TRANSITIONS.get(item.status, set()):
            raise ValueError(f"Không thể duyệt video từ trạng thái '{item.status}'")

    if item.media_type != "image":
        _move_pair(paths, item, paths.approved_broll_dir, "approved_broll")
    if proof_src_path and proof_src_path.is_file():
        proof_dest = paths.proofs_dir / f"{video_id}_proof{proof_src_path.suffix.lower()}"
        shutil.copy2(str(proof_src_path), str(proof_dest))
        item.permission_proof_path = f"proofs/{proof_dest.name}"

    if trim_ranges is not None:
        item.trim_ranges = _normalize_trim_ranges(trim_ranges, item.duration)
    item.permission_note = permission_note.strip()
    item.status = "approved" if item.status != "self_shot" else "self_shot"
    item.approved_at = item.approved_at or now_iso()
    item.rejected_at = None
    item.mute_audio = True
    save_manifest(manifest, paths.manifest_json)
    return item


def reject_video(
    product_id: str,
    video_id: str,
    *,
    reason: str = "",
    base_dir: Path | None = None,
) -> VaultVideoItem:
    paths = get_product_paths(product_id, base_dir=base_dir)
    paths.ensure_dirs()
    manifest = load_manifest(paths.manifest_json, paths.product_id)
    item = _find_item(manifest, video_id)
    if item.status == "self_shot":
        raise ValueError("Video self_shot không nằm trong luồng xin phép")

    if item.media_type != "image":
        _move_pair(paths, item, paths.reference_pending_dir, "reference_pending")
    item.status = "rejected"
    item.rejected_at = now_iso()
    if reason.strip():
        item.permission_note = reason.strip()
    save_manifest(manifest, paths.manifest_json)
    return item


def update_trim_ranges(
    product_id: str,
    video_id: str,
    trim_ranges: list[tuple[float, float]],
    *,
    base_dir: Path | None = None,
) -> VaultVideoItem:
    paths = get_product_paths(product_id, base_dir=base_dir)
    manifest = load_manifest(paths.manifest_json, paths.product_id)
    item = _find_item(manifest, video_id)
    item.trim_ranges = _normalize_trim_ranges(trim_ranges, item.duration)
    save_manifest(manifest, paths.manifest_json)
    return item


def set_selected_for_render(
    product_id: str,
    video_id: str,
    selected: bool,
    *,
    base_dir: Path | None = None,
) -> VaultVideoItem:
    paths = get_product_paths(product_id, base_dir=base_dir)
    manifest = load_manifest(paths.manifest_json, paths.product_id)
    item = _find_item(manifest, video_id)
    item.selected_for_render = bool(selected)
    save_manifest(manifest, paths.manifest_json)
    return item


def import_self_shot(
    product_id: str,
    src_video: Path,
    *,
    caption: str = "Tự quay",
    trim_ranges: list[tuple[float, float]] | None = None,
    base_dir: Path | None = None,
) -> VaultVideoItem:
    if not src_video.is_file():
        raise FileNotFoundError(src_video)
    paths = get_product_paths(product_id, base_dir=base_dir)
    paths.ensure_dirs()
    manifest = load_manifest(paths.manifest_json, paths.product_id)

    digest = sha256_file(src_video)
    for existing in manifest.items:
        if existing.sha256_hash == digest:
            raise ValueError(f"Video trùng nội dung đã có sẵn trong vault ({existing.video_id})")

    info = media.probe(src_video)
    vid_id = f"self_{digest[:10]}"
    ext = src_video.suffix.lower() or ".mp4"
    dest = paths.approved_broll_dir / f"{vid_id}{ext}"
    shutil.copy2(str(src_video), str(dest))

    thumb_dest = paths.approved_broll_dir / f"{vid_id}.jpg"
    try:
        media.extract_frame(dest, min(0.5, float(info.get("duration") or 0) * 0.3), thumb_dest)
        thumb_rel = f"approved_broll/{thumb_dest.name}"
    except Exception:
        thumb_rel = None

    dur = round(float(info.get("duration") or 0.0), 2)
    item = VaultVideoItem(
        video_id=vid_id,
        source_type="self_shot",
        source_url=None,
        creator_handle="self",
        caption=caption.strip() or src_video.stem,
        duration=dur,
        width=int(info.get("width") or 0),
        height=int(info.get("height") or 0),
        sha256_hash=digest,
        status="self_shot",
        file_rel_path=f"approved_broll/{dest.name}",
        thumb_rel_path=thumb_rel,
        approved_at=now_iso(),
        permission_note="Tự quay",
        trim_ranges=_normalize_trim_ranges(trim_ranges or [], dur),
        mute_audio=True,
    )
    manifest.items.append(item)
    save_manifest(manifest, paths.manifest_json)
    return item


def _normalize_trim_ranges(ranges: list[tuple[float, float]], duration: float) -> list[tuple[float, float]]:
    cleaned: list[tuple[float, float]] = []
    for st, en in ranges:
        s = max(0.0, float(st))
        e = min(float(en), duration) if duration > 0 else float(en)
        if e - s >= 0.5:
            cleaned.append((round(s, 2), round(e, 2)))
    return cleaned
