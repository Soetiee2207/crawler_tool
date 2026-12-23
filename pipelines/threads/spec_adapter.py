"""Backward-compatible Threads Project model & RenderSpec v1.0 adapter."""

from __future__ import annotations

import shutil
import uuid
from datetime import datetime
from pathlib import Path
from typing import Callable, Literal

from pydantic import BaseModel, Field, field_validator

from core import media, renderer, tts
from core.spec import (
    AntiDupConfig,
    Background,
    CardLayoutPreset,
    MemeItem,
    MusicItem,
    OverlayItem,
    RandomLoopBackground,
    RenderSpec,
    Segment,
    SfxItem,
    SubtitleStyle,
    TextItem,
)
from core.timeline import SILENT_SEGMENT, Timeline
from core.validator import preflight_check
from .storage import Store


class Project(BaseModel):
    id: str | None = None
    name: str = ""
    post_codes: list[str] = []
    segments: list[Segment]
    texts: list[TextItem] = []
    memes: list[MemeItem] = []
    sfx: list[SfxItem] = []
    music: list[MusicItem] = []
    background: Background
    voice: str = Field(default_factory=lambda: tts.get_default_voice())
    precision: Literal["fp32", "int8"] = "fp32"
    speed: float = Field(1.1, ge=0.7, le=1.8)
    gap: float = Field(0.30, ge=0, le=5)
    silent: float = Field(SILENT_SEGMENT, ge=0.1, le=60)
    theme: Literal["light", "dark"] = "light"
    auto_ducking: bool = False
    lock_meme_duration: bool = True
    wait_for_memes: bool = True
    hide_card_during_meme: bool = False
    mute_meme_audio_during_tts: bool = True
    watermark: str | None = None
    anti_dup: AntiDupConfig | None = None
    keep_posts: bool = False
    publish_at: str | None = None
    card_layout_preset: CardLayoutPreset = "center"
    subtitle_style: SubtitleStyle | None = None
    overlays: list[OverlayItem] = []
    caption: str = ""
    hashtags: list[str] = Field(default_factory=list)

    @field_validator("publish_at")
    @classmethod
    def _check_publish_at(cls, v: str | None) -> str | None:
        if not v:
            return None
        return datetime.fromisoformat(v).strftime("%Y-%m-%dT%H:%M")


def project_to_spec(project: Project) -> RenderSpec:
    """Convert Threads Project into neutral RenderSpec v1.0 (100% identical behavior defaults)."""
    return RenderSpec(
        schema_version="1.0",
        project_id=project.id,
        title=project.name,
        segments=project.segments,
        texts=project.texts,
        memes=project.memes,
        sfx=project.sfx,
        music=project.music,
        background=RandomLoopBackground(path=project.background.path, start=project.background.start),
        card_layout_preset=project.card_layout_preset,
        subtitle_style=project.subtitle_style,
        overlays=project.overlays,
        voice=project.voice,
        precision=project.precision,
        speed=project.speed,
        gap=project.gap,
        silent=project.silent,
        theme=project.theme,
        auto_ducking=project.auto_ducking,
        lock_meme_duration=project.lock_meme_duration,
        wait_for_memes=project.wait_for_memes,
        hide_card_during_meme=project.hide_card_during_meme,
        mute_meme_audio_during_tts=project.mute_meme_audio_during_tts,
        watermark=project.watermark,
        anti_dup=project.anti_dup,
    )


def render(
    store: Store,
    project: Project,
    on_progress: Callable[[float, str], None] = lambda f, m: None,
) -> dict:
    if not project.segments:
        raise ValueError("Timeline chưa có thẻ nào")
    work = renderer.WORK_DIR / uuid.uuid4().hex[:10]
    work.mkdir(parents=True, exist_ok=True)
    try:
        out = work / "out.mp4"
        spec = project_to_spec(project)
        tl, bg_start, bg_meta = renderer.render_spec(
            spec,
            work,
            out,
            preview=False,
            data_root=store.data_dir,
            on_progress=on_progress,
        )
        total = tl.total
        first_code = project.post_codes[0] if project.post_codes else (project.segments[0].post_code or "video")
        thumb = out.with_suffix(".jpg")
        media.run(["ffmpeg", "-y", "-v", "error", "-ss", "1", "-i", str(out), "-frames:v", "1",
                   "-vf", "scale=360:-2", str(thumb)])
        video_config = project.model_dump(
            include={"voice", "precision", "speed", "theme", "post_codes", "caption", "hashtags"}
        ) | {
            "background_file": project.background.path,
            "background_start": round(bg_start, 2),
            "anti_dup": bg_meta.get("anti_dup"),
            "music_file": project.music[0].path if project.music else None,
            "segments": len(project.segments),
            "memes": len(project.memes),
            "sfx": len(project.sfx),
        }
        title = (
            project.name.strip()
            or next((x.text for x in project.texts if x.text.strip()), "")
            or project.segments[0].display_text[:80]
        )
        out, thumb = store.place_video(out, thumb, store.video_dest(project.publish_at, title, first_code))
        video_id = store.add_video(first_code, title, out, thumb, round(total, 2), video_config, project.publish_at)
        if not project.keep_posts:
            store.archive_used(project.post_codes or [first_code], video_id)
        on_progress(1.0, "Xong")
        return {"id": video_id, "path": str(out), "duration": total}
    finally:
        shutil.rmtree(work, ignore_errors=True)


def render_preview(project: Project, data_root: Path | None = None) -> tuple[Path, float]:
    spec = project_to_spec(project)
    return renderer.render_preview(spec, data_root=data_root)


def preflight_project(
    project: Project,
    voice_durations: dict[str, float] | None = None,
    card_boxes: dict[str, tuple[int, int, int, int]] | None = None,
    data_root: Path | None = None,
) -> dict:
    return preflight_check(
        project_to_spec(project),
        voice_durations=voice_durations,
        card_boxes=card_boxes,
        data_root=data_root,
    )


def project_timeline(project: Project, voice_durations: dict[str, float]) -> Timeline:
    return Timeline(project_to_spec(project), voice_durations)
