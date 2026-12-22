"""Hard-guardrail B-roll clip builder for Affiliate RenderSpec."""

from __future__ import annotations

from pathlib import Path

from core.spec import ClipItem
from ..paths import get_product_paths
from .manifest import load_manifest


class NoApprovedBrollError(RuntimeError):
    """Raised when no valid approved/self_shot clips exist inside approved_broll/."""


def build_clips(product_id: str, *, base_dir: Path | None = None) -> list[ClipItem]:
    """Build muted B-roll clips STRICTLY from approved_broll/ (status in approved | self_shot).

    Never falls back to reference_pending/ or external gameplay folders.
    """
    paths = get_product_paths(product_id, base_dir=base_dir)
    manifest = load_manifest(paths.manifest_json, paths.product_id)
    approved_root = paths.approved_broll_dir.resolve()

    clips: list[ClipItem] = []
    for item in manifest.items:
        if item.media_type != "video":
            continue
        if item.status not in ("approved", "self_shot"):
            continue
        if not item.selected_for_render:
            continue
        candidate = (paths.media_dir / item.file_rel_path).resolve()
        # Hard physical isolation check
        if not candidate.is_relative_to(approved_root) or not candidate.is_file():
            continue

        ranges = item.trim_ranges
        if not ranges:
            dur = float(item.duration or 3.5)
            st = 0.5 if dur > 3.0 else 0.0
            en = min(dur, st + 3.5) if dur > 0 else 3.5
            if en - st >= 0.5:
                ranges = [(round(st, 2), round(en, 2))]

        for st, en in ranges:
            s = max(0.0, float(st))
            e = float(en)
            if e - s < 0.5:
                continue
            clips.append(
                ClipItem(
                    path=str(candidate),
                    start=s,
                    end=e,
                    mute_audio=True,
                )
            )

    if not clips:
        raise NoApprovedBrollError(
            "Chưa có video B-roll hợp lệ nào trong approved_broll/ (cần tự quay hoặc duyệt xin phép trước khi render)."
        )
    return clips
