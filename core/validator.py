"""Preflight / Dry-run Summary validation for RenderSpec."""

from __future__ import annotations

import re
import subprocess
from pathlib import Path
from typing import Literal

from . import NO_WINDOW, cards, config as app_config, media, sanitizer, tts
from .spec import RenderSpec
from .timeline import (
    WATERMARK_Y,
    W,
    Timeline,
    boxes_overlap,
    meme_size,
    meme_xy,
    overlay_xy,
    placed_card,
    resolve_meme_trigger,
)


def measure_audio_peak(src: Path) -> float | None:
    """Measure peak audio volume (max_volume dB) via ffmpeg volumedetect (cached)."""
    cached = media._thumb_path(src, "volpeak", "txt")
    if cached.exists():
        txt = cached.read_text().strip()
        return float(txt) if txt else None
    try:
        res = subprocess.run(
            ["ffmpeg", "-y", "-i", str(src), "-af", "volumedetect", "-f", "null", "-"],
            capture_output=True, text=True, timeout=15, creationflags=NO_WINDOW,
        )
        m = re.search(r"max_volume:\s*([-\d.]+)\s*dB", res.stderr)
        val = float(m.group(1)) if m else None
    except (OSError, subprocess.SubprocessError, ValueError):
        val = None
    cached.parent.mkdir(parents=True, exist_ok=True)
    cached.write_text("" if val is None else f"{val:.2f}")
    return val


def preflight_check(
    spec: RenderSpec,
    voice_durations: dict[str, float] | None = None,
    card_boxes: dict[str, tuple[int, int, int, int]] | None = None,
    data_root: Path | None = None,
) -> dict:
    """Dry-run check before rendering: pacing, text sync, audio exclusivity, geometry overlaps."""
    vdurs = dict(voice_durations or {})
    if not vdurs:
        for seg in spec.segments:
            if seg.read_text.strip():
                wav = tts.synthesize(seg.read_text.strip(), seg.voice or spec.voice, spec.precision)
                vdurs[seg.id] = tts.duration_of(wav)
    tl = Timeline(spec, vdurs)

    app_cfg = app_config.load_config()
    wm_text = (app_cfg.watermark_text if spec.watermark is None else spec.watermark).strip()
    wm_bbox: tuple[int, int, int, int] | None = None
    if wm_text:
        wm_img = cards.render_watermark(wm_text)
        wx = (W - wm_img.width) // 2
        wm_bbox = (wx, WATERMARK_Y, wx + wm_img.width, WATERMARK_Y + wm_img.height)

    if card_boxes is None:
        card_boxes = {}
        for seg in spec.segments:
            c, (cx, cy) = placed_card(seg, spec.theme, preset=spec.card_layout_preset, data_root=data_root)
            card_boxes[seg.id] = (cx, cy, cx + c.width, cy + c.height)

    tts_spans = [(tl.seg[s.id][0], tl.seg_read_end[s.id]) for s in spec.segments if s.read_text.strip()]
    warnings: list[dict] = []
    scenes_report: list[dict] = []
    overlaps: list[dict] = []

    for idx, seg in enumerate(spec.segments, start=1):
        style: Literal["post", "comment"] = "post" if seg.kind == "post" else "comment"
        lines = sanitizer.count_card_lines(seg.display_text, style)
        diff = sanitizer.display_vs_tts_diff(seg.display_text, seg.read_text)
        tts_dur = round(tl.seg_read_len.get(seg.id, 0.0), 2)
        seg_memes = [m for m in spec.memes if m.anchor.seg == seg.id]
        meme_id = seg_memes[0].path if seg_memes else None
        meme_trig = resolve_meme_trigger(seg_memes[0]) if seg_memes else None

        diff_warn = diff > sanitizer.TEXT_MISMATCH_THRESHOLD
        if diff_warn:
            warnings.append({"type": "text_mismatch", "seg_id": seg.id, "message": f"Cảnh #{idx}: TTS lệch chữ {int(diff * 100)}%"})
        if lines > 5:
            warnings.append({"type": "wall_of_text", "seg_id": seg.id, "message": f"Cảnh #{idx}: {lines} dòng (>5)"})
        if seg.read_text.strip() and tts_dur > sanitizer.MAX_SCENE_TTS_SEC:
            warnings.append({"type": "too_long_tts", "seg_id": seg.id, "message": f"Cảnh #{idx}: TTS dài {tts_dur}s (>7.0s)"})

        cb = card_boxes[seg.id]
        if wm_bbox and boxes_overlap(cb, wm_bbox):
            overlaps.append({"scene": idx, "pair": "card_vs_watermark", "card_bbox": cb, "watermark_bbox": wm_bbox})

        seg_meme_start = round(tl.memes[seg_memes[0].id][0], 2) if seg_memes else None
        tts_end_val = round(tl.seg_read_end.get(seg.id, 0.0), 2)
        if seg_memes and meme_trig == "after_tts" and seg_meme_start is not None and seg_meme_start < tts_end_val:
            warnings.append({"type": "meme_early", "seg_id": seg.id, "message": f"Cảnh #{idx}: meme bật lúc {seg_meme_start}s trước khi TTS dứt ({tts_end_val}s)"})

        audio_owner = tl.audio_plan["owner_by_seg"].get(seg.id, "none")
        scenes_report.append({
            "scene_id": seg.id,
            "index": idx,
            "tts_duration": tts_dur,
            "tts_end": tts_end_val,
            "meme_id": meme_id,
            "meme_trigger": meme_trig,
            "meme_start": seg_meme_start,
            "audio_owner_after_tts": audio_owner,
            "word_count": len(seg.read_text.split()),
            "display_vs_tts_diff": diff,
            "display_vs_tts_diff_warning": diff_warn,
            "card_lines": lines,
            "card_bbox": cb,
        })

    audio_peaks: list[dict] = []
    meme_boxes: list[dict] = []
    for m in spec.memes:
        st, en = tl.memes[m.id]
        src = media.safe_material(m.path, "memes")
        cb = card_boxes.get(m.anchor.seg) if m.anchor.seg else None
        max_avail_h = max(120, WATERMARK_Y - 16 - (cb[3] + 16)) if cb else None
        w, h = meme_size(src, m.size, max_avail_h=max_avail_h)
        mx, my = meme_xy(m.position, w, h, card_bottom=cb[3] if cb else None)
        mb = (mx, my, mx + w, my + h)
        meme_boxes.append({"id": m.id, "path": m.path, "bbox": mb, "size": [w, h]})
        if max(w, h) < 320 and h < 200:
            warnings.append({"type": "meme_too_small", "seg_id": m.anchor.seg, "message": f"Meme {Path(m.path).name} quá nhỏ ({w}x{h})"})
        if wm_bbox and boxes_overlap(mb, wm_bbox):
            overlaps.append({"meme_id": m.id, "pair": "meme_vs_watermark", "meme_bbox": mb, "watermark_bbox": wm_bbox})
        if cb and boxes_overlap(cb, mb):
            overlaps.append({"meme_id": m.id, "pair": "card_vs_meme", "card_bbox": cb, "meme_bbox": mb})

        overlaps_tts = any(min(en, te) - max(st, ts) > 0.05 for ts, te in tts_spans)
        peak = measure_audio_peak(src) if media.probe(src)["has_audio"] else None
        is_allowed = m.id in tl.audio_plan["allowed_meme_audio_ids"]
        audio_peaks.append({
            "kind": "meme",
            "id": m.id,
            "path": m.path,
            "source_peak_db": peak,
            "target_lufs": -17.0,
            "muted_during_tts": bool((not is_allowed) or (spec.mute_meme_audio_during_tts and overlaps_tts)),
        })

    for x in spec.sfx:
        if x.id not in tl.audio_plan["allowed_sfx_ids"]:
            continue
        src = media.safe_material(x.path, "sfx")
        cat_sfx = tl.audio_plan["sfx_cat_map"].get(x.id, "reaction")
        audio_peaks.append({
            "kind": f"sfx_{cat_sfx}",
            "id": x.id,
            "path": x.path,
            "source_peak_db": measure_audio_peak(src),
            "target_lufs": -22.0 if cat_sfx == "transition" else -17.0,
            "muted_during_tts": False,
        })

    for ov in spec.overlays:
        if ov.text.strip():
            ov_img = cards.render_overlay_banner(ov.text, kind=ov.type, bg_color=ov.bg_color, text_color=ov.text_color)
            ox, oy = overlay_xy(ov_img, ov)
            ob = (ox, oy, ox + ov_img.width, oy + ov_img.height)
            if wm_bbox and boxes_overlap(ob, wm_bbox):
                overlaps.append({"overlay_id": ov.id, "pair": "overlay_vs_watermark", "overlay_bbox": ob, "watermark_bbox": wm_bbox})

    if overlaps:
        warnings.append({"type": "bbox_overlap", "seg_id": None, "message": f"Phát hiện {len(overlaps)} vùng giao nhau layout"})

    trailing_gap = round(tl.total - tl.last_tts_end, 2)
    has_trailing_meme = bool(
        spec.segments
        and any(m.anchor.seg == spec.segments[-1].id and resolve_meme_trigger(m) in {"after_tts", "end"} for m in spec.memes)
    )
    if trailing_gap > 1.5 and not has_trailing_meme:
        warnings.append({"type": "trailing_dead_time", "seg_id": None, "message": f"Dư {trailing_gap}s sau câu đọc cuối (>1.5s)"})

    return {
        "predicted_total_duration": round(tl.total, 2),
        "last_tts_end_time": round(tl.last_tts_end, 2),
        "trailing_gap": trailing_gap,
        "scenes": scenes_report,
        "audio_peaks": audio_peaks,
        "geometry": {
            "watermark_bbox": wm_bbox,
            "meme_boxes": meme_boxes,
            "overlaps": overlaps,
        },
        "warnings": warnings,
        "ok": len(warnings) == 0,
    }
