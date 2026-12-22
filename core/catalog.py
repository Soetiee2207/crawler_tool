"""Quản lý kho tài nguyên chuẩn hóa (materials/assets_catalog.json)."""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from . import media, tts

CATALOG_PATH = media.MATERIALS_DIR / "assets_catalog.json"

BgmMood = Literal["funny_upbeat", "drama_tension", "chill", "sad"]
VoiceRoleKey = Literal[
    "narrator",
    "comment_male_1",
    "comment_female_1",
    "comment_male_2",
    "comment_female_2",
]

VOICE_ROLE_SPECS: list[tuple[VoiceRoleKey, str, str]] = [
    ("narrator", "male", "Người kể bài gốc"),
    ("comment_male_1", "male", "Comment nam 1"),
    ("comment_female_1", "female", "Comment nữ 1"),
    ("comment_male_2", "male", "Comment nam 2"),
    ("comment_female_2", "female", "Comment nữ 2"),
]

FOLDER_MOOD_MAP: dict[str, BgmMood] = {
    "funny": "funny_upbeat",
    "happy": "funny_upbeat",
    "upbeat": "funny_upbeat",
    "scary": "drama_tension",
    "horror": "drama_tension",
    "drama": "drama_tension",
    "tension": "drama_tension",
    "sad": "sad",
    "chill": "chill",
}


class VoiceRole(BaseModel):
    voice_id: str = ""
    gender: Literal["male", "female"] = "male"
    role: str = ""


class BgmAsset(BaseModel):
    id: str
    file_path: str
    mood: BgmMood = "chill"


class MemeAsset(BaseModel):
    id: str
    file_path: str
    context: str = ""
    default_duration: float = Field(3.0, ge=1.0, le=6.0)
    has_chroma: bool = True
    has_audio: bool = False
    quality_flag: Literal["ok", "opaque_box"] = "ok"


SfxCategory = Literal["transition", "reaction"]


class SfxAsset(BaseModel):
    id: str
    file_path: str
    context: str = ""
    category: SfxCategory = "reaction"


class AssetCatalog(BaseModel):
    version: int = 1
    voices: dict[str, VoiceRole] = Field(default_factory=dict)
    bgm: list[BgmAsset] = Field(default_factory=list)
    memes: list[MemeAsset] = Field(default_factory=list)
    sfx: list[SfxAsset] = Field(default_factory=list)


def _slugify(text: str, prefix: str) -> str:
    norm = unicodedata.normalize("NFKD", text)
    ascii_text = norm.encode("ascii", "ignore").decode("ascii").lower()
    slug = re.sub(r"[^a-z0-9]+", "_", ascii_text).strip("_")
    slug = re.sub(r"_+", "_", slug)[:48].strip("_") or "item"
    return f"{prefix}_{slug}"


def _unique_id(base_id: str, used: set[str]) -> str:
    if base_id not in used:
        used.add(base_id)
        return base_id
    n = 2
    while f"{base_id}_{n}" in used:
        n += 1
    cand = f"{base_id}_{n}"
    used.add(cand)
    return cand


def _suggest_bgm_mood(category: str, name: str) -> BgmMood:
    cat_low = category.lower()
    name_low = name.lower()
    for key, mood in FOLDER_MOOD_MAP.items():
        if key in cat_low or key in name_low:
            return mood
    return "chill"


def _suggest_meme_context(category: str, name: str) -> str:
    clean_name = re.sub(r"-[A-Za-z0-9]{8}$", "", name)
    clean_name = re.sub(r"\bgreen[-_ ]?screen\b", "", clean_name, flags=re.I)
    clean_name = re.sub(r"\bmeme\b", "", clean_name, flags=re.I)
    clean_name = re.sub(r"[-_]+", " ", clean_name).strip()
    cat_clean = category.replace("_", " ").strip()
    if cat_clean and cat_clean.lower() not in {"cat memes", "trending memes", "video của tôi"}:
        return f"{cat_clean}: {clean_name}".strip(": ")
    return clean_name or cat_clean


def _suggest_sfx_context(category: str, name: str) -> str:
    stem = name.split("__")[0]
    clean_name = re.sub(r"[-_]+", " ", stem).strip()
    cat_clean = category.replace("_", " ").strip()
    if cat_clean and cat_clean.lower() not in {"khác", "câu nói việt"}:
        return f"{cat_clean} — {clean_name}".strip(" —")
    return clean_name or cat_clean


def _default_voices(existing: dict[str, VoiceRole] | None = None) -> dict[str, VoiceRole]:
    existing = existing or {}
    try:
        available = tts.list_voices()
    except Exception:
        available = []

    default_voice = tts.get_default_voice()
    males = [v["id"] for v in available if str(v.get("gender", "")).lower() in {"male", "nam", "m"}]
    females = [v["id"] for v in available if str(v.get("gender", "")).lower() in {"female", "nữ", "nu", "f"}]
    all_ids = [v["id"] for v in available] or ([default_voice] if default_voice else [])
    if not males:
        males = all_ids
    if not females:
        females = all_ids

    out: dict[str, VoiceRole] = {}
    m_idx = 0
    f_idx = 0
    for key, gender, role_desc in VOICE_ROLE_SPECS:
        prev = existing.get(key)
        if prev and prev.voice_id:
            out[key] = VoiceRole(
                voice_id=prev.voice_id,
                gender=prev.gender,
                role=prev.role or role_desc,
            )
            continue
        if key == "narrator":
            vid = default_voice if default_voice in all_ids else (males[0] if males else default_voice)
        elif gender == "female":
            vid = females[f_idx % len(females)] if females else default_voice
            f_idx += 1
        else:
            vid = males[m_idx % len(males)] if males else default_voice
            m_idx += 1
        out[key] = VoiceRole(voice_id=vid, gender=gender, role=role_desc)
    return out


def load_catalog(path: Path = CATALOG_PATH) -> AssetCatalog:
    if not path.exists():
        return scan_and_merge_catalog(path)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        cat = AssetCatalog.model_validate(data)
        if not cat.voices:
            cat.voices = _default_voices()
        return cat
    except Exception:
        return scan_and_merge_catalog(path)


def save_catalog(catalog: AssetCatalog, path: Path = CATALOG_PATH) -> AssetCatalog:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(catalog.model_dump(), ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return catalog


_TRANSITION_KEYWORDS = (
    "pop", "whoosh", "swoosh", "swish", "click", "slide", "shutter",
    "chuyển_cảnh", "chuyen_canh", "transition", "ding", "ting",
)


def _suggest_sfx_category(item: dict) -> SfxCategory:
    dur = float(item.get("duration") or 0)
    text = f"{item.get('category', '')} {item.get('name', '')}".lower()
    if dur <= 0.45 or any(kw in text for kw in _TRANSITION_KEYWORDS):
        return "transition"
    return "reaction"


def scan_and_merge_catalog(path: Path = CATALOG_PATH) -> AssetCatalog:
    """Scan materials/ and build or merge assets_catalog.json without losing manual edits."""
    prev: AssetCatalog | None = None
    prev_raw_memes: dict[str, dict] = {}
    prev_raw_sfx: dict[str, dict] = {}
    if path.exists():
        try:
            raw_json = json.loads(path.read_text(encoding="utf-8"))
            prev = AssetCatalog.model_validate(raw_json)
            prev_raw_memes = {m.get("file_path", ""): m for m in raw_json.get("memes", []) if isinstance(m, dict)}
            prev_raw_sfx = {s.get("file_path", ""): s for s in raw_json.get("sfx", []) if isinstance(s, dict)}
        except Exception:
            prev = None

    mats = media.list_materials()
    prev_bgm = {b.file_path: b for b in (prev.bgm if prev else [])}
    prev_memes = {m.file_path: m for m in (prev.memes if prev else [])}
    prev_sfx = {s.file_path: s for s in (prev.sfx if prev else [])}

    used_bgm: set[str] = set()
    bgm_list: list[BgmAsset] = []
    for item in mats.get("music", []):
        fp = item["path"]
        old = prev_bgm.get(fp)
        bid = _unique_id(old.id if old else _slugify(item["name"], "bgm"), used_bgm)
        mood = old.mood if old else _suggest_bgm_mood(item["category"], item["name"])
        bgm_list.append(BgmAsset(id=bid, file_path=fp, mood=mood))

    used_memes: set[str] = set()
    meme_list: list[MemeAsset] = []
    for item in mats.get("memes", []):
        fp = item["path"]
        old = prev_memes.get(fp)
        raw_old = prev_raw_memes.get(fp, {})
        mid = _unique_id(old.id if old else _slugify(item["name"], "meme"), used_memes)
        ctx = old.context if (old and old.context.strip()) else _suggest_meme_context(item["category"], item["name"])
        dur = old.default_duration if old else round(min(4.0, max(2.0, float(item.get("duration") or 3.0))), 1)
        try:
            src = media.safe_material(fp, "memes")
            key = media.detect_key_color(src)
            has_chroma = bool(key)
            probed_audio = bool(media.probe(src).get("has_audio", False))
        except Exception:
            has_chroma = True
            probed_audio = False
        has_audio = bool(raw_old["has_audio"]) if "has_audio" in raw_old else probed_audio
        flag: Literal["ok", "opaque_box"] = "ok" if has_chroma else "opaque_box"
        meme_list.append(
            MemeAsset(
                id=mid,
                file_path=fp,
                context=ctx,
                default_duration=dur,
                has_chroma=has_chroma,
                has_audio=has_audio,
                quality_flag=flag,
            )
        )

    used_sfx: set[str] = set()
    sfx_list: list[SfxAsset] = []
    for item in mats.get("sfx", []):
        fp = item["path"]
        old = prev_sfx.get(fp)
        raw_old = prev_raw_sfx.get(fp, {})
        sid = _unique_id(old.id if old else _slugify(item["name"].split("__")[0], "sfx"), used_sfx)
        ctx = old.context if (old and old.context.strip()) else _suggest_sfx_context(item["category"], item["name"])
        sfx_cat: SfxCategory = old.category if (old and "category" in raw_old) else _suggest_sfx_category(item)
        sfx_list.append(SfxAsset(id=sid, file_path=fp, context=ctx, category=sfx_cat))

    voices = _default_voices(prev.voices if prev else None)
    catalog = AssetCatalog(version=1, voices=voices, bgm=bgm_list, memes=meme_list, sfx=sfx_list)
    return save_catalog(catalog, path)


def compact_for_prompt(catalog: AssetCatalog) -> dict:
    """Rút gọn catalog để nhúng vào prompt AI, tiết kiệm token mà vẫn đủ ngữ cảnh chọn."""
    return {
        "voices": {
            k: {"gender": v.gender, "role": v.role}
            for k, v in catalog.voices.items()
        },
        "bgm": [{"id": b.id, "mood": b.mood} for b in catalog.bgm],
        "memes": [
            {
                "id": m.id,
                "context": m.context,
                "default_duration": m.default_duration,
                "has_audio": m.has_audio,
            }
            for m in catalog.memes
            if m.quality_flag == "ok"
        ],
        "sfx": [
            {"id": s.id, "context": s.context, "category": s.category}
            for s in catalog.sfx
        ],
    }
