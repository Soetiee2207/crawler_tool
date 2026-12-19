"""Backward-compatible facade re-exporting core render modules and Threads script/adapter helpers."""

from __future__ import annotations

from pathlib import Path

from core.renderer import PREVIEW_DIR, WORK_DIR, nvenc_available, render_spec  # noqa: F401
from core.spec import (  # noqa: F401
    Anchor,
    Background,
    MemeItem,
    MusicItem,
    Position,
    RenderSpec,
    Segment,
    SfxItem,
    TextItem,
    new_id,
)
from core.timeline import (  # noqa: F401
    AFTER_TTS_PAD,
    CARD_BOTTOM_MAX,
    CARD_TOP,
    FPS,
    LEAD_IN,
    MEME_MAX_H,
    MEME_MAX_W,
    MEME_MIN_H,
    MEME_MIN_W,
    MEME_ZONE_BOTTOM,
    MEME_ZONE_TOP,
    SAFE_BOTTOM,
    SCENE_TAIL_PAD,
    SILENT_SEGMENT,
    TAIL,
    TEXT_TOP,
    WATERMARK_Y,
    H,
    W,
    Timeline as _CoreTimeline,
    card_image,
    card_xy,
    meme_key,
    meme_size,
    meme_xy,
    placed_card,
    resolve_meme_trigger,
    resolve_scene_audio_plan,
    text_xy,
)
from core.validator import measure_audio_peak, preflight_check as _core_preflight_check  # noqa: F401
from pipelines.threads.script_builder import build_script, first_image, is_self_thread  # noqa: F401
from pipelines.threads.spec_adapter import (  # noqa: F401
    Project,
    project_to_spec,
    render,
    render_preview,
)


class Timeline(_CoreTimeline):
    """Compat wrapper accepting either Project or RenderSpec."""

    def __init__(self, project_or_spec: Project | RenderSpec, voice_durations: dict[str, float]) -> None:
        spec = project_or_spec if isinstance(project_or_spec, RenderSpec) else project_to_spec(project_or_spec)
        super().__init__(spec, voice_durations)


def preflight_check(
    project_or_spec: Project | RenderSpec,
    voice_durations: dict[str, float] | None = None,
    card_boxes: dict[str, tuple[int, int, int, int]] | None = None,
    data_root: Path | None = None,
) -> dict:
    spec = project_or_spec if isinstance(project_or_spec, RenderSpec) else project_to_spec(project_or_spec)
    return _core_preflight_check(spec, voice_durations=voice_durations, card_boxes=card_boxes, data_root=data_root)
