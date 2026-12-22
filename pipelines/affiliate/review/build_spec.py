"""Build validated RenderSpec v1.0 from Affiliate draft + approved_broll and render via core."""

from __future__ import annotations

import shutil
import uuid
from datetime import datetime
from pathlib import Path
from typing import Callable

from core import catalog, config as app_config, media, renderer, sanitizer, tts
from core.spec import (
    Anchor,
    AntiDupConfig,
    CardLayoutPreset,
    ClipSequenceBackground,
    MemeItem,
    MusicItem,
    OverlayItem,
    RenderSpec,
    Segment,
    SfxItem,
)
from core.validator import preflight_check
from ..fusion_director import AffiliateScriptDraft, load_draft
from ..media_vault import NoApprovedBrollError, build_clips
from ..paths import get_product_paths
from ..store import AffiliateStore


class PriceNotConfirmedError(ValueError):
    """Raised when user has not confirmed today's price before rendering."""


def build_render_spec(
    product_id: str,
    *,
    draft: AffiliateScriptDraft | None = None,
    card_layout_preset: CardLayoutPreset = "top_compact",
    speed: float = 1.1,
    voice: str | None = None,
    base_dir: Path | None = None,
) -> RenderSpec:
    """Assemble RenderSpec v1.0 strictly enforcing approved B-roll and confirmed price."""
    active_draft = draft or load_draft(product_id, base_dir=base_dir)
    if not active_draft:
        raise ValueError(f"Chưa có kịch bản nháp cho sản phẩm '{product_id}'")
    if not active_draft.confirmed_price_today.strip():
        raise PriceNotConfirmedError("Bắt buộc xác nhận 'Giá hôm nay' trước khi render video Affiliate.")

    # Hard Guardrail: raises NoApprovedBrollError if 0 valid clips exist in approved_broll/
    clips = build_clips(product_id, base_dir=base_dir)

    cfg = app_config.load_config()
    cat = catalog.load_catalog()
    voice_by_role = cat.voices
    default_voice = (
        (voice or "").strip()
        or cfg.default_voice.strip()
        or (voice_by_role.get("narrator").voice_id if voice_by_role.get("narrator") else "")
        or tts.get_default_voice()
    )

    meme_by_id = {m.id: m for m in cat.memes}
    sfx_by_id = {s.id: s for s in cat.sfx}

    paths = get_product_paths(product_id, base_dir=base_dir)
    media_root = paths.media_dir.resolve()
    segments: list[Segment] = []
    memes: list[MemeItem] = []
    sfx_items: list[SfxItem] = []

    for idx, sc in enumerate(active_draft.scenes):
        clean_disp = sanitizer.sanitize_display_text(sc.display_text)
        read_txt = sc.tts_text.strip() or tts.normalize_for_speech(clean_disp)
        role_cfg = voice_by_role.get(sc.voice_role)
        seg_voice = voice or (role_cfg.voice_id if role_cfg and role_cfg.voice_id else default_voice)

        resolved_image_path: str | None = None
        if sc.image_rel_path:
            cand_img = (media_root / sc.image_rel_path).resolve()
            if cand_img.is_relative_to(media_root) and cand_img.is_file():
                resolved_image_path = str(cand_img)

        seg = Segment(
            id=sc.id,
            post_code=active_draft.product_id,
            kind="post",
            code=f"aff_{idx + 1}",
            username=active_draft.product_name[:28],
            verified=False,
            display_text=clean_disp,
            read_text=read_txt,
            image_path=resolved_image_path,
            badge=sc.label or f"Giá hôm nay: {active_draft.confirmed_price_today}",
            voice=seg_voice,
        )
        split_segs = sanitizer.split_long_segment(seg, max_lines=4)
        segments.extend(split_segs)
        anchor_seg = split_segs[-1]

        meme_has_audio = False
        if sc.meme_id and sc.meme_id in meme_by_id:
            m_asset = meme_by_id[sc.meme_id]
            meme_has_audio = m_asset.has_audio
            try:
                m_src = media.safe_material(m_asset.file_path, "memes")
                m_full = media.probe(m_src)["duration"]
            except Exception:
                m_full = 3.5
            dur = sanitizer.clamp_meme_duration(m_asset.default_duration, m_full)
            trig = "start" if sc.meme_trigger == "start" else "after_tts"
            memes.append(
                MemeItem(
                    path=m_asset.file_path,
                    anchor=Anchor(seg=anchor_seg.id, offset=0.0, edge="start" if trig == "start" else "end"),
                    trigger=trig,
                    duration=dur,
                    position="bottom-center",
                    size=0.62,
                    volume=0.80,
                )
            )

        if sc.sfx_id and sc.sfx_id in sfx_by_id:
            s_asset = sfx_by_id[sc.sfx_id]
            if s_asset.category == "transition":
                sfx_items.append(
                    SfxItem(
                        path=s_asset.file_path,
                        anchor=Anchor(seg=anchor_seg.id, offset=0.0, edge="start"),
                        category="transition",
                        duration=0.30,
                        volume=0.35,
                    )
                )
            elif not meme_has_audio:
                sfx_items.append(
                    SfxItem(
                        path=s_asset.file_path,
                        anchor=Anchor(seg=anchor_seg.id, offset=0.0, edge="end"),
                        category="reaction",
                        volume=0.80,
                    )
                )

    music_items: list[MusicItem] = []
    if active_draft.bgm_path:
        try:
            media.safe_material(active_draft.bgm_path, "music")
            music_items.append(MusicItem(path=active_draft.bgm_path, start=0.0, end=None, volume=0.25))
        except Exception:
            pass

    cta_text = active_draft.cta_text.strip() or f"Giỏ hàng góc trái • Giá hôm nay {active_draft.confirmed_price_today}"
    overlays = [
        OverlayItem(
            id="aff_price_badge",
            type="price_tag",
            position="bottom-center",
            start=0.4,
            end=None,
            text=cta_text,
            bg_color="#111111E0",
            text_color="#FFFFFF",
        )
    ]

    return RenderSpec(
        schema_version="1.0",
        project_id=f"aff_{active_draft.product_id}",
        title=active_draft.title or active_draft.product_name,
        segments=segments,
        memes=memes,
        sfx=sfx_items,
        music=music_items,
        background=ClipSequenceBackground(type="clip_sequence", clips=clips),
        card_layout_preset=card_layout_preset,
        overlays=overlays,
        voice=default_voice,
        precision="fp32",
        speed=speed,
        gap=0.25,
        theme=cfg.default_theme,
        auto_ducking=cfg.auto_ducking,
        lock_meme_duration=True,
        wait_for_memes=True,
        hide_card_during_meme=False,
        mute_meme_audio_during_tts=True,
        watermark=cfg.watermark_text,
        anti_dup=AntiDupConfig(enabled=cfg.anti_dup_enabled, allow_hflip=False),
    )


def preflight_affiliate(
    product_id: str,
    *,
    draft: AffiliateScriptDraft | None = None,
    card_layout_preset: CardLayoutPreset = "top_compact",
    voice: str | None = None,
    base_dir: Path | None = None,
) -> dict:
    spec = build_render_spec(
        product_id,
        draft=draft,
        card_layout_preset=card_layout_preset,
        voice=voice,
        base_dir=base_dir,
    )
    return preflight_check(spec)


def preview_affiliate(
    product_id: str,
    *,
    draft: AffiliateScriptDraft | None = None,
    card_layout_preset: CardLayoutPreset = "top_compact",
    voice: str | None = None,
    base_dir: Path | None = None,
) -> tuple[Path, float]:
    spec = build_render_spec(
        product_id,
        draft=draft,
        card_layout_preset=card_layout_preset,
        voice=voice,
        base_dir=base_dir,
    )
    out = renderer.PREVIEW_DIR / f"aff_{product_id}.mp4"
    return renderer.render_preview(spec, out_path=out)


def render_affiliate(
    product_id: str,
    *,
    draft: AffiliateScriptDraft | None = None,
    card_layout_preset: CardLayoutPreset = "top_compact",
    voice: str | None = None,
    store: AffiliateStore | None = None,
    base_dir: Path | None = None,
    on_progress: Callable[[float, str], None] = lambda f, m: None,
) -> dict:
    spec = build_render_spec(
        product_id,
        draft=draft,
        card_layout_preset=card_layout_preset,
        voice=voice,
        base_dir=base_dir,
    )
    paths = get_product_paths(product_id, base_dir=base_dir)
    paths.ensure_dirs()

    work = renderer.WORK_DIR / ("aff_" + uuid.uuid4().hex[:8])
    work.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    dest = paths.outputs_dir / f"{product_id}_{stamp}.mp4"
    tmp_out = work / "out.mp4"
    try:
        tl, _, _ = renderer.render_spec(spec, work, tmp_out, preview=False, on_progress=on_progress)
        shutil.move(str(tmp_out), str(dest))
        vid_id = None
        if store is not None:
            vid_id = store.add_video(product_id, spec.title, dest, round(tl.total, 2), spec.model_dump())
        on_progress(1.0, "Xong")
        return {"id": vid_id, "product_id": product_id, "path": str(dest), "duration": round(tl.total, 2)}
    finally:
        shutil.rmtree(work, ignore_errors=True)


__all__ = [
    "NoApprovedBrollError",
    "PriceNotConfirmedError",
    "build_render_spec",
    "preflight_affiliate",
    "preview_affiliate",
    "render_affiliate",
]
