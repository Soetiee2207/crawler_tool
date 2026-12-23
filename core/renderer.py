"""Stable FFmpeg 9:16 video & 3-bus audio mastering renderer from RenderSpec v1.0."""

from __future__ import annotations

import logging
import random
import shutil
import subprocess
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Callable

import numpy as np
import soundfile as sf
from PIL import Image

from . import NO_WINDOW, PROJECT_ROOT, cards, config as app_config, media, tts
from .spec import AntiDupConfig, ClipSequenceBackground, ImageSlideshowBackground, RenderSpec
from .timeline import (
    FPS,
    WATERMARK_Y,
    H,
    Timeline,
    W,
    meme_key,
    meme_size,
    meme_xy,
    overlay_xy,
    placed_card,
    text_xy,
)
from .validator import preflight_check

log = logging.getLogger(__name__)

WORK_DIR = PROJECT_ROOT / ".cache" / "render"
PREVIEW_DIR = PROJECT_ROOT / ".cache" / "preview"


@lru_cache(maxsize=1)
def nvenc_available() -> bool:
    try:
        res = subprocess.run(
            ["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=black:s=128x128:d=0.1",
             "-frames:v", "1", "-c:v", "h264_nvenc", "-f", "null", "-"],
            capture_output=True, text=True, timeout=10, creationflags=NO_WINDOW,
        )
        return res.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def _video_codec_args(use_nvenc: bool, preview: bool = False) -> list[str]:
    if use_nvenc:
        preset = "p1" if preview else "p4"
        cq = "27" if preview else "21"
        return ["-c:v", "h264_nvenc", "-preset", preset, "-rc", "vbr", "-cq", cq, "-b:v", "0", "-pix_fmt", "yuv420p"]
    preset = "ultrafast" if preview else "veryfast"
    crf = "26" if preview else "21"
    return ["-c:v", "libx264", "-preset", preset, "-crf", crf, "-pix_fmt", "yuv420p"]


def _resolve_anti_dup(spec: RenderSpec, app_cfg: app_config.AppConfig) -> AntiDupConfig:
    if spec.anti_dup is not None:
        return spec.anti_dup
    return AntiDupConfig(
        enabled=app_cfg.anti_dup_enabled,
        allow_hflip=app_cfg.anti_dup_hflip,
    )


def _build_anti_dup_filters(cfg: AntiDupConfig) -> tuple[str, dict]:
    if not cfg.enabled:
        return "", {"enabled": False}
    rng = random.Random(cfg.seed)
    parts: list[str] = []

    z_lo, z_hi = min(cfg.zoom_min, cfg.zoom_max), max(cfg.zoom_min, cfg.zoom_max)
    z = rng.uniform(z_lo, z_hi)
    zw = max(W, (int(round(W * z)) // 2) * 2)
    zh = max(H, (int(round(H * z)) // 2) * 2)
    ox = rng.randint(0, max(0, zw - W))
    oy = rng.randint(0, max(0, zh - H))
    if zw > W or zh > H:
        parts.append(f"scale={zw}:{zh}:flags=bicubic,crop={W}:{H}:{ox}:{oy}")

    b = rng.uniform(-cfg.brightness_delta, cfg.brightness_delta)
    c = 1.0 + rng.uniform(-cfg.contrast_delta, cfg.contrast_delta)
    s = 1.0 + rng.uniform(-cfg.saturation_delta, cfg.saturation_delta)
    parts.append(f"eq=brightness={b:.4f}:contrast={c:.4f}:saturation={s:.4f}")

    flipped = bool(cfg.allow_hflip and rng.random() < 0.5)
    if flipped:
        parts.append("hflip")

    meta = {
        "enabled": True,
        "zoom": round(z, 4),
        "crop_offset": [ox, oy],
        "brightness": round(b, 4),
        "contrast": round(c, 4),
        "saturation": round(s, 4),
        "hflip": flipped,
    }
    return ",".join(parts), meta


def _build_background_filters(
    spec: RenderSpec,
    total: float,
    fps: int,
    add_input: Callable[..., int],
    anti_dup_cfg: AntiDupConfig | None = None,
    work_dir: Path | None = None,
) -> tuple[list[str], float, dict]:
    ad_suffix, ad_meta = _build_anti_dup_filters(anti_dup_cfg) if anti_dup_cfg else ("", {"enabled": False})
    ad_chain = f",{ad_suffix}" if ad_suffix else ""
    bg_spec = spec.background
    if isinstance(bg_spec, ImageSlideshowBackground) or bg_spec.type == "image_slideshow":
        if not bg_spec.slides:
            raise ValueError("ImageSlideshowBackground rỗng")
        slides_dir = (work_dir or WORK_DIR) / "slides"
        slides_dir.mkdir(parents=True, exist_ok=True)
        # Pre-compose each unique slide image into a clean 1080x1920 PNG
        composed_cache: dict[tuple[str, bool, float], Path] = {}
        slide_filters: list[str] = []
        concat_inputs: list[str] = []
        target_dur = total + 0.5
        accum = 0.0
        idx = 0
        while accum < target_dur and idx < 60:
            sl = bg_spec.slides[idx % len(bg_spec.slides)]
            src_img = Path(sl.path)
            if not src_img.is_file():
                raise FileNotFoundError(f"Không tìm thấy ảnh nền: {sl.path}")
            ckey = (str(src_img), bool(sl.blur_bg), round(float(sl.fg_width_frac), 2))
            if ckey not in composed_cache:
                out_png = slides_dir / f"slide_{len(composed_cache):03d}.png"
                composed = cards.compose_product_slide(
                    src_img,
                    width=W,
                    height=H,
                    blur_bg=sl.blur_bg,
                    fg_width_frac=sl.fg_width_frac,
                )
                composed.save(out_png)
                composed_cache[ckey] = out_png
            dur = max(0.5, min(float(sl.duration), target_dur - accum))
            frames = max(1, int(round(dur * fps)))
            z_start = float(sl.zoom_start)
            z_end = max(z_start, float(sl.zoom_end))
            z_step = (z_end - z_start) / max(1, frames)
            inp = add_input("-i", str(composed_cache[ckey]))
            slide_filters.append(
                f"[{inp}:v]scale={W}:{H},setsar=1,"
                f"zoompan=z='min(zoom+{z_step:.6f},{z_end:.4f})':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
                f"d={frames}:s={W}x{H}:fps={fps},setpts=PTS-STARTPTS[bgs{idx}]"
            )
            concat_inputs.append(f"[bgs{idx}]")
            accum += dur
            idx += 1
        slide_filters.append("".join(concat_inputs) + f"concat=n={len(concat_inputs)}:v=1:a=0{ad_chain}[v0]")
        return (
            slide_filters,
            0.0,
            {"type": "image_slideshow", "slide_count": len(bg_spec.slides), "anti_dup": ad_meta},
        )
    if isinstance(bg_spec, ClipSequenceBackground) or bg_spec.type == "clip_sequence":
        slice_specs: list[tuple[Path, float, float]] = []
        target_dur = total + 0.5
        accum = 0.0
        base_slices: list[tuple[Path, float, float]] = []
        for clip in bg_spec.clips:
            src = Path(clip.path)
            if not src.is_file():
                raise FileNotFoundError(f"Không tìm thấy clip nền: {clip.path}")
            dur = float(media.probe(src)["duration"] or 0.0)
            st = min(max(0.0, clip.start), max(0.0, dur - 0.1)) if dur > 0 else clip.start
            en = min(clip.end, dur) if (clip.end is not None and dur > 0) else (clip.end or dur)
            seg_len = max(0.1, en - st)
            base_slices.append((src, st, st + seg_len))
        if not base_slices:
            raise ValueError("ClipSequenceBackground rỗng")

        idx = 0
        while accum < target_dur and idx < 120:
            src, st, en = base_slices[idx % len(base_slices)]
            slice_specs.append((src, st, en))
            accum += max(0.1, en - st)
            idx += 1

        clip_filters: list[str] = []
        concat_inputs: list[str] = []
        for k, (src, st, en) in enumerate(slice_specs):
            inp = add_input("-ss", f"{st:.3f}", "-to", f"{en:.3f}", "-i", str(src))
            clip_filters.append(
                f"[{inp}:v]setpts=PTS-STARTPTS,"
                f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1,fps={fps}[bgc{k}]"
            )
            concat_inputs.append(f"[bgc{k}]")
        clip_filters.append("".join(concat_inputs) + f"concat=n={len(slice_specs)}:v=1:a=0{ad_chain}[v0]")
        return clip_filters, 0.0, {"type": "clip_sequence", "clip_count": len(base_slices), "anti_dup": ad_meta}

    bg = media.safe_material(bg_spec.path, "backgrounds")
    bg_dur = media.probe(bg)["duration"]
    if bg_dur > total + 0.5:
        max_start = max(0.0, bg_dur - total - 0.5)
        bg_start = random.uniform(0.0, max_start) if bg_spec.start < 0 else min(bg_spec.start, max_start)
        i_bg = add_input("-ss", f"{bg_start:.2f}", "-t", f"{total + 0.5:.2f}", "-i", str(bg))
    else:
        bg_start = 0.0
        i_bg = add_input("-stream_loop", "-1", "-t", f"{total + 0.5:.2f}", "-i", str(bg))
    return (
        [f"[{i_bg}:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1,fps={fps}{ad_chain}[v0]"],
        bg_start,
        {"type": "random_loop", "path": bg_spec.path, "start": round(bg_start, 2), "anti_dup": ad_meta},
    )


def render_spec(
    spec: RenderSpec,
    work: Path,
    out: Path,
    *,
    preview: bool = False,
    data_root: Path | None = None,
    on_progress: Callable[[float, str], None] = lambda f, m: None,
) -> tuple[Timeline, float, dict]:
    if not spec.segments:
        raise ValueError("Timeline chưa có thẻ nào")
    work.mkdir(parents=True, exist_ok=True)

    clips: dict[str, np.ndarray] = {}
    sr = 48_000
    for i, seg in enumerate(spec.segments):
        on_progress(0.5 * i / len(spec.segments), f"Giọng đọc thẻ {i + 1}/{len(spec.segments)}")
        if seg.read_text.strip():
            wav = tts.synthesize(seg.read_text.strip(), seg.voice or spec.voice, spec.precision)
            audio, sr = sf.read(wav, dtype="float32")
            clips[seg.id] = audio if audio.ndim == 1 else audio.mean(axis=1)
    tl = Timeline(spec, {k: len(v) / sr for k, v in clips.items()})
    total = tl.total

    voice = np.zeros(int((total * spec.speed + 1) * sr), np.float32)
    for seg_id, clip in clips.items():
        pos = int(tl.seg[seg_id][0] * spec.speed * sr)
        voice[pos:pos + len(clip)] += clip[: len(voice) - pos]
    voice_path = work / "voice.wav"
    sf.write(voice_path, voice, sr)

    on_progress(0.52, "Vẽ thẻ và chữ")
    starts = [tl.seg[s.id][0] for s in spec.segments]
    shows = list(zip(starts, starts[1:] + [total]))
    card_pngs = []
    badge_pngs = []
    card_boxes: dict[str, tuple[int, int, int, int]] = {}
    sub_style = spec.subtitle_style
    for i, seg in enumerate(spec.segments):
        c, xy = placed_card(
            seg,
            spec.theme,
            preset=spec.card_layout_preset,
            data_root=data_root,
            subtitle_style=sub_style,
        )
        path = work / f"card_{i:03d}.png"
        c.save(path)
        card_pngs.append((path, xy))
        card_boxes[seg.id] = (xy[0], xy[1], xy[0] + c.width, xy[1] + c.height)
        show_badge = True if sub_style is None else bool(sub_style.show_badge)
        if spec.card_layout_preset == "visual_subtitle" and show_badge and seg.badge and seg.badge.strip():
            b_img = cards.render_pill_badge(
                seg.badge.strip(),
                bg_color=sub_style.badge_bg_color if sub_style else "#111111CC",
                text_color=sub_style.badge_text_color if sub_style else "#FFFFFF",
            )
            b_path = work / f"badge_{i:03d}.png"
            b_img.save(b_path)
            b_y_pct = sub_style.badge_y_pct if sub_style else 0.11
            b_xy = ((W - b_img.width) // 2, int(round(H * b_y_pct)))
            badge_pngs.append((b_path, b_xy, shows[i]))

    if not preview:
        report = preflight_check(
            spec,
            {k: len(v) / sr for k, v in clips.items()},
            card_boxes=card_boxes,
            data_root=data_root,
        )
        log.info(
            "Preflight: total=%.2fs, last_tts=%.2fs, scenes=%d, overlaps=%d, warnings=%d",
            report["predicted_total_duration"],
            report["last_tts_end_time"],
            len(report["scenes"]),
            len(report["geometry"]["overlaps"]),
            len(report["warnings"]),
        )
        for sc_rep in report["scenes"]:
            log.info(
                "  Scene #%d: tts_end=%.2fs | meme_start=%s | owner=%s | lines=%d",
                sc_rep["index"], sc_rep["tts_end"], sc_rep["meme_start"], sc_rep["audio_owner_after_tts"], sc_rep["card_lines"],
            )
        for w in report["warnings"]:
            log.warning("Preflight cảnh báo: %s", w["message"])

    text_pngs = []
    for k, x in enumerate(spec.texts):
        if not x.text.strip():
            continue
        img = cards.render_title(x.text)
        path = work / f"text_{k:03d}.png"
        img.save(path)
        text_pngs.append((path, text_xy(img, x.position), tl.texts[x.id]))

    show_by_seg = {seg.id: span for seg, span in zip(spec.segments, shows)}
    overlay_pngs = []
    for k, ov in enumerate(spec.overlays):
        if ov.anchor_seg and ov.anchor_seg in show_by_seg:
            st, en = show_by_seg[ov.anchor_seg]
        else:
            st = min(total, ov.start)
            en = min(total, ov.end if ov.end is not None else total)
        if en - st < 0.05:
            continue
        if ov.asset_path and Path(ov.asset_path).is_file():
            img = Image.open(ov.asset_path).convert("RGBA")
        elif ov.text.strip():
            img = cards.render_overlay_banner(ov.text, kind=ov.type, bg_color=ov.bg_color, text_color=ov.text_color)
        else:
            continue
        path = work / f"overlay_{k:03d}.png"
        img.save(path)
        overlay_pngs.append((path, overlay_xy(img, ov), (st, en)))

    app_cfg = app_config.load_config()
    watermark_text = (app_cfg.watermark_text if spec.watermark is None else spec.watermark).strip()
    watermark_png: Path | None = None
    if watermark_text:
        watermark_png = work / "watermark.png"
        cards.render_watermark(watermark_text).save(watermark_png)

    inputs: list[list[str]] = []

    def add_input(*args: str) -> int:
        inputs.append(list(args))
        return len(inputs) - 1

    fps = 24 if preview else FPS
    anti_dup_cfg = _resolve_anti_dup(spec, app_cfg)
    bg_filters, bg_start, bg_meta = _build_background_filters(
        spec, total, fps, add_input, anti_dup_cfg=anti_dup_cfg, work_dir=work
    )
    i_voice = add_input("-i", str(voice_path))

    filters = list(bg_filters)
    cur, n = "v0", 0

    def overlay(src: str, x: int | str, y: int | str, extra: str = "") -> None:
        nonlocal cur, n
        n += 1
        filters.append(f"[{cur}][{src}]overlay={x}:{y}{extra}[v{n}]")
        cur = f"v{n}"

    meme_spans = list(tl.memes.values())
    for (path, (x, y)), (a, b) in zip(card_pngs, shows):
        expr = f"between(t,{a:.3f},{b:.3f})"
        if spec.hide_card_during_meme:
            overlaps = [(ma, mb) for ma, mb in meme_spans if mb > a and ma < b]
            for ma, mb in overlaps:
                expr += f"*not(between(t,{ma:.3f},{mb:.3f}))"
        overlay(f"{add_input('-i', str(path))}:v", x, y, f":enable='{expr}'")

    for path, (x, y), (a, b) in badge_pngs:
        overlay(f"{add_input('-i', str(path))}:v", x, y, f":enable='between(t,{a:.3f},{b:.3f})'")

    tts_spans = [(tl.seg[s.id][0], tl.seg_read_end[s.id]) for s in spec.segments if s.read_text.strip()]

    def _overlaps_tts(a: float, b: float) -> bool:
        return any(min(b, te) - max(a, ts) > 0.05 for ts, te in tts_spans)

    audio: list[str] = []
    sfx_meme_labels: list[str] = []
    bgm_labels: list[str] = []
    for k, m in enumerate(spec.memes):
        st, en = tl.memes[m.id]
        dur = en - st
        if st >= total or dur < 0.05:
            continue
        src = media.safe_material(m.path, "memes")
        cb = card_boxes.get(m.anchor.seg) if m.anchor.seg else None
        max_avail_h = max(120, WATERMARK_Y - 16 - (cb[3] + 16)) if cb else None
        w, h = meme_size(src, m.size, max_avail_h=max_avail_h)
        x, y = meme_xy(m.position, w, h, card_bottom=cb[3] if cb else None)
        i_m = add_input("-i", str(src))
        chain = f"[{i_m}:v]trim=0:{dur:.3f},setpts=PTS-STARTPTS,"
        if key := meme_key(m, src):
            kg, kb = int(key[4:6], 16), int(key[6:8], 16)
            chain += f"chromakey={key}:0.16:0.08,despill=type={'green' if kg >= kb else 'blue'},"
        chain += f"scale={w}:{h},setpts=PTS+{st:.3f}/TB[m{k}]"
        filters.append(chain)
        overlay(f"m{k}", x, y, ":eof_action=pass")
        overlaps_tts = _overlaps_tts(st, en)
        is_allowed_audio = m.id in tl.audio_plan["allowed_meme_audio_ids"]
        if is_allowed_audio and media.probe(src)["has_audio"] and m.volume > 0 and not (spec.mute_meme_audio_during_tts and overlaps_tts):
            eff_vol = min(m.volume, 1.0)
            fade_d = min(0.10, dur / 2.0)
            fade_st = max(0.0, dur - fade_d)
            audio.append(
                f"[{i_m}:a]atrim=0:{dur:.3f},asetpts=PTS-STARTPTS,loudnorm=I=-17:TP=-2.0:LRA=8,"
                f"aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,"
                f"volume={eff_vol:.2f},afade=t=out:st={fade_st:.3f}:d={fade_d:.3f},"
                f"adelay={int(st * 1000)}:all=1[ma{k}]"
            )
            sfx_meme_labels.append(f"ma{k}")

    for k, x in enumerate(spec.sfx):
        if x.id not in tl.audio_plan["allowed_sfx_ids"]:
            continue
        st, en = tl.sfx[x.id]
        dur = en - st
        if st >= total or dur < 0.05 or x.volume <= 0:
            continue
        i_s = add_input("-i", str(media.safe_material(x.path, "sfx")))
        cat_sfx = tl.audio_plan["sfx_cat_map"].get(x.id, "reaction")
        target_i = "-22" if cat_sfx == "transition" else "-17"
        eff_vol = min(x.volume, 0.85 if cat_sfx == "transition" else 1.0)
        fade_d = min(0.10, dur / 2.0)
        fade_st = max(0.0, dur - fade_d)
        audio.append(
            f"[{i_s}:a]atrim=0:{dur:.3f},asetpts=PTS-STARTPTS,loudnorm=I={target_i}:TP=-2.0:LRA=8,"
            f"aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,"
            f"volume={eff_vol:.2f},afade=t=out:st={fade_st:.3f}:d={fade_d:.3f},"
            f"adelay={int(st * 1000)}:all=1[sx{k}]"
        )
        sfx_meme_labels.append(f"sx{k}")

    for path, (x, y), (a, b) in text_pngs:
        overlay(f"{add_input('-i', str(path))}:v", x, y, f":enable='between(t,{a:.3f},{b:.3f})'")

    for path, (x, y), (a, b) in overlay_pngs:
        overlay(f"{add_input('-i', str(path))}:v", x, y, f":enable='between(t,{a:.3f},{b:.3f})'")

    if watermark_png is not None:
        with Image.open(watermark_png) as wm_img:
            wm_x = (W - wm_img.width) // 2
        overlay(f"{add_input('-i', str(watermark_png))}:v", wm_x, WATERMARK_Y)

    for k, mu in enumerate(spec.music):
        st = min(mu.start, total)
        en = min(mu.end if mu.end is not None else total, total)
        if en - st < 0.3:
            continue
        i_mu = add_input("-stream_loop", "-1", "-i", str(media.normalized_music(media.safe_material(mu.path, "music"))))
        d = en - st
        eff_bgm_vol = min(mu.volume, 0.28)
        audio.append(
            f"[{i_mu}:a]atrim=0:{d:.3f},asetpts=PTS-STARTPTS,volume={eff_bgm_vol:.3f},"
            f"aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,"
            f"afade=t=in:d={min(0.8, d / 4):.2f},afade=t=out:st={max(0, d - 1.5):.2f}:d={min(1.5, d / 3):.2f},"
            f"adelay={int(st * 1000)}:all=1[mu{k}]"
        )
        bgm_labels.append(f"mu{k}")

    has_sfx = len(sfx_meme_labels) > 0
    has_bgm = len(bgm_labels) > 0
    duck_bgm = has_bgm and spec.auto_ducking
    voice_chain = (
        f"[{i_voice}:a]atempo={spec.speed:.3f},loudnorm=I=-14:TP=-1.5:LRA=7,"
        f"aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo"
    )
    if has_sfx:
        filters.append(f"{voice_chain},asplit=2[voice_out][voice_sc_sfx]")
    elif duck_bgm:
        filters.append(f"{voice_chain},asplit=2[fg_final][fg_sc_bgm]")
    else:
        filters.append(f"{voice_chain}[fg_final]")

    filters += audio

    if has_sfx:
        if len(sfx_meme_labels) == 1:
            sfx_in = f"[{sfx_meme_labels[0]}]"
        else:
            filters.append(
                "".join(f"[{a}]" for a in sfx_meme_labels)
                + f"amix=inputs={len(sfx_meme_labels)}:duration=longest:normalize=0[sfx_mix]"
            )
            sfx_in = "[sfx_mix]"
        filters.append(f"{sfx_in}[voice_sc_sfx]sidechaincompress=threshold=0.02:ratio=6:attack=15:release=250[sfx_ducked]")
        if duck_bgm:
            filters.append(
                "[voice_out][sfx_ducked]amix=inputs=2:duration=longest:normalize=0,asplit=2[fg_final][fg_sc_bgm]"
            )
        else:
            filters.append("[voice_out][sfx_ducked]amix=inputs=2:duration=longest:normalize=0[fg_final]")

    if has_bgm:
        if len(bgm_labels) == 1:
            bgm_in = f"[{bgm_labels[0]}]"
        else:
            filters.append(
                "".join(f"[{a}]" for a in bgm_labels)
                + f"amix=inputs={len(bgm_labels)}:duration=longest:normalize=0[bgm_mix]"
            )
            bgm_in = "[bgm_mix]"
        if duck_bgm:
            filters.append(
                f"{bgm_in}[fg_sc_bgm]sidechaincompress=threshold=0.012:ratio=16:attack=15:release=180:makeup=1[bgm_ducked]"
            )
            filters.append(
                "[fg_final][bgm_ducked]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.92:attack=5:release=50[aout]"
            )
        else:
            filters.append(
                f"[fg_final]{bgm_in}amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.92:attack=5:release=50[aout]"
            )
    else:
        filters.append("[fg_final]alimiter=limit=0.92:attack=5:release=50[aout]")

    if preview:
        filters.append(f"[{cur}]scale=540:960:flags=fast_bilinear[vout]")
        cur = "vout"

    base_cmd = ["ffmpeg", "-y", "-v", "error", "-nostats", "-progress", "pipe:1"]
    for args in inputs:
        base_cmd += args
    base_cmd += ["-filter_complex", ";".join(filters), "-map", f"[{cur}]", "-map", "[aout]", "-t", f"{total:.3f}", "-r", str(fps)]
    abr = "128k" if preview else "192k"
    tail_args = [
        "-map_metadata", "-1",
        "-map_chapters", "-1",
        "-fflags", "+bitexact",
        "-flags:v", "+bitexact",
        "-flags:a", "+bitexact",
        "-c:a", "aac", "-b:a", abr, "-ar", "48000",
        "-movflags", "+faststart",
        str(out),
    ]

    use_nvenc = app_cfg.encoder == "nvenc" or (app_cfg.encoder == "auto" and nvenc_available())
    cmd = base_cmd + _video_codec_args(use_nvenc, preview=preview) + tail_args
    (work / "ffmpeg_cmd.txt").write_text(" ".join(cmd), encoding="utf-8")
    try:
        _run_ffmpeg(cmd, total, work, lambda f: on_progress(0.55 + 0.43 * f, f"Dựng video {int(f * 100)}%"))
    except RuntimeError as e:
        if not use_nvenc or app_cfg.encoder == "nvenc":
            raise
        log.warning("NVENC lỗi (%s), tự động chuyển sang libx264 (CPU)", e)
        cmd = base_cmd + _video_codec_args(False, preview=preview) + tail_args
        (work / "ffmpeg_cmd.txt").write_text(" ".join(cmd), encoding="utf-8")
        _run_ffmpeg(cmd, total, work, lambda f: on_progress(0.55 + 0.43 * f, f"Dựng video (CPU) {int(f * 100)}%"))
    return tl, bg_start, bg_meta


def render_preview(
    spec: RenderSpec,
    *,
    out_path: Path | None = None,
    data_root: Path | None = None,
) -> tuple[Path, float]:
    if not spec.segments:
        raise ValueError("Timeline chưa có thẻ nào")
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    work = WORK_DIR / ("prev_" + uuid.uuid4().hex[:8])
    work.mkdir(parents=True, exist_ok=True)
    dest = out_path or (PREVIEW_DIR / f"{spec.project_id or 'draft'}.mp4")
    tmp_out = work / "preview.mp4"
    try:
        tl, _, _ = render_spec(spec, work, tmp_out, preview=True, data_root=data_root)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(tmp_out, dest)
        return dest, round(tl.total, 2)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _run_ffmpeg(cmd: list[str], total: float, work: Path, on_frac: Callable[[float], None]) -> None:
    err_path = work / "ffmpeg_err.txt"
    with open(err_path, "w") as err:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=err, text=True, creationflags=NO_WINDOW)
        assert proc.stdout
        for line in proc.stdout:
            if line.startswith("out_time_us="):
                try:
                    on_frac(min(1.0, int(line.split("=")[1]) / 1e6 / total))
                except ValueError:
                    pass
        proc.wait()
        proc.stdout.close()
    if proc.returncode != 0:
        raise RuntimeError("ffmpeg lỗi:\n" + err_path.read_text()[-1500:])
