"""Crawler for sound effects from audibleatlas.com/vn into materials/sfx/."""

from __future__ import annotations

import logging
import re
import shutil
import tempfile
from pathlib import Path
from typing import Callable, Literal
from urllib.parse import urlencode

import httpx
from pydantic import BaseModel, Field

from core import catalog, media

from . import extract_next_f_stream, iter_json_objects

log = logging.getLogger(__name__)

AUDIBLEATLAS_BASE = "https://www.audibleatlas.com"
AUDIBLEATLAS_CDN = "https://mnqxhzsjzfmoskmnvofn.supabase.co/storage/v1/object/public/sounds"
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"

_TRANSITION_KW = (
    "pop", "whoosh", "swoosh", "swish", "click", "slide", "shutter",
    "transition", "ding", "ting", "chuyển",
)


class AudibleAtlasCrawlOptions(BaseModel):
    country: Literal["vn", "us", "global"] = "vn"
    view: Literal["trending", "popular", "newest"] = "trending"
    query: str = ""
    limit: int = Field(30, ge=1, le=200)
    pages: int = Field(3, ge=1, le=15)
    max_duration: float = Field(5.0, ge=0.2, le=30.0)
    min_favorites: int = Field(0, ge=0)
    sfx_category_filter: Literal["all", "transition", "reaction"] = "all"
    skip_existing: bool = True
    auto_tag_ai: bool = True


def _build_url(opts: AudibleAtlasCrawlOptions, page: int) -> str:
    params: dict[str, str | int] = {"page": page}
    if opts.view != "trending":
        params["sort"] = opts.view
    if opts.query.strip():
        params["q"] = opts.query.strip()
        return f"{AUDIBLEATLAS_BASE}/search?{urlencode(params)}"
    prefix = "" if opts.country == "global" else f"/{opts.country}"
    return f"{AUDIBLEATLAS_BASE}{prefix or '/'}?{urlencode(params)}"


def parse_audibleatlas_html(html: str) -> list[dict]:
    """Extract sound items from audibleatlas.com HTML RSC stream."""
    stream = extract_next_f_stream(html) or html
    items: list[dict] = []
    seen: set[str] = set()
    for obj in iter_json_objects(stream, '"audioPath"'):
        audio_path = str(obj.get("audioPath") or "").strip()
        slug = str(obj.get("slug") or "").strip()
        title = str(obj.get("title") or slug).strip()
        if not audio_path or obj.get("isPrivate"):
            continue
        key = slug or audio_path
        if key in seen:
            continue
        seen.add(key)
        items.append({
            "id": obj.get("id"),
            "slug": slug or re.sub(r"[^a-zA-Z0-9_-]+", "-", title.lower()).strip("-"),
            "title": title,
            "audio_path": audio_path,
            "play_count": int(obj.get("playCount") or 0),
            "favorite_count": int(obj.get("favoriteCount") or 0),
            "url": f"{AUDIBLEATLAS_CDN}/{audio_path.lstrip('/')}",
        })
    return items


def _existing_slugs(base: Path) -> set[str]:
    if not base.exists():
        return set()
    out: set[str] = set()
    for f in base.rglob("*"):
        if f.is_file() and f.suffix.lower() in media.KINDS["sfx"][1]:
            out.add(f.stem.rsplit("__", 1)[-1].lower())
            out.add(f.stem.lower())
    return out


def _suggest_group(title: str) -> str:
    low = title.lower()
    if any(k in low for k in _TRANSITION_KW):
        return "chuyển_cảnh"
    if re.search(r"[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]", low):
        return "câu_nói_việt"
    return "phản_ứng"


def _filename(title: str, slug: str, ext: str) -> str:
    clean_t = re.sub(r"[^\w]+", "-", title.lower()).strip("-_")[:50] or "sfx"
    clean_s = re.sub(r"[^a-zA-Z0-9_-]+", "-", slug.lower()).strip("-_")[:50] or "item"
    return f"{clean_t}__{clean_s}{ext}"


def crawl_audibleatlas(
    opts: AudibleAtlasCrawlOptions,
    on_progress: Callable[[float, str], None] = lambda f, m: None,
) -> dict:
    """Download filtered SFX from audibleatlas.com/vn into materials/sfx/."""
    base = media.MATERIALS_DIR / media.KINDS["sfx"][0]
    base.mkdir(parents=True, exist_ok=True)
    existing = _existing_slugs(base)

    candidates: list[dict] = []
    seen_urls: set[str] = set()
    headers = {"User-Agent": USER_AGENT}
    with httpx.Client(timeout=25, follow_redirects=True, headers=headers) as client:
        for page in range(1, opts.pages + 1):
            url = _build_url(opts, page)
            on_progress(0.05 + 0.15 * (page / opts.pages), f"Đang quét audibleatlas trang {page}/{opts.pages}...")
            try:
                resp = client.get(url)
                resp.raise_for_status()
            except Exception as e:
                log.warning("Lỗi tải %s: %s", url, e)
                continue
            parsed = parse_audibleatlas_html(resp.text)
            if not parsed:
                break
            for item in parsed:
                if item["url"] in seen_urls:
                    continue
                seen_urls.add(item["url"])
                if item["favorite_count"] < opts.min_favorites:
                    continue
                candidates.append(item)
                if len(candidates) >= opts.limit * 2:
                    break
            if len(candidates) >= opts.limit * 2:
                break

        downloaded: list[dict] = []
        skipped = 0
        errors: list[str] = []

        with tempfile.TemporaryDirectory(prefix="aa_dl_") as tmpdir:
            tmp_dir = Path(tmpdir)
            for item in candidates:
                if len(downloaded) >= opts.limit:
                    break
                slug = str(item["slug"])
                if opts.skip_existing and slug.lower() in existing:
                    skipped += 1
                    continue

                on_progress(
                    0.22 + 0.55 * (len(downloaded) / max(1, opts.limit)),
                    f"Tải SFX ({len(downloaded) + 1}/{opts.limit}): {item['title'][:40]}",
                )
                ext = Path(item["audio_path"]).suffix.lower() or ".mp3"
                tmp_file = tmp_dir / f"{slug}{ext}"
                try:
                    with client.stream("GET", item["url"]) as r:
                        r.raise_for_status()
                        with tmp_file.open("wb") as f:
                            for chunk in r.iter_bytes(32768):
                                f.write(chunk)
                    info = media.probe(tmp_file)
                    dur = float(info["duration"] or 0.0)
                    if dur <= 0.05 or dur > opts.max_duration:
                        tmp_file.unlink(missing_ok=True)
                        continue
                except Exception as e:
                    errors.append(f"{item['title']}: {e}")
                    tmp_file.unlink(missing_ok=True)
                    continue

                suggested_cat: Literal["transition", "reaction"] = (
                    "transition"
                    if (dur <= 0.45 or any(kw in item["title"].lower() for kw in _TRANSITION_KW))
                    else "reaction"
                )
                if opts.sfx_category_filter != "all" and suggested_cat != opts.sfx_category_filter:
                    tmp_file.unlink(missing_ok=True)
                    continue

                group_dir = base / _suggest_group(item["title"])
                group_dir.mkdir(parents=True, exist_ok=True)
                dest = group_dir / _filename(item["title"], slug, ext)
                shutil.move(str(tmp_file), str(dest))
                existing.add(slug.lower())

                rel_path = dest.relative_to(base).as_posix()
                downloaded.append({
                    "file_path": rel_path,
                    "title": item["title"],
                    "tags": "",
                    "description": f"favorites={item['favorite_count']}",
                    "duration": round(dur, 2),
                    "category": suggested_cat,
                })

    tagged = 0
    if downloaded:
        on_progress(0.82, "Cập nhật catalog...")
        if opts.auto_tag_ai:
            on_progress(0.86, f"AI đang gán metadata cho {len(downloaded)} SFX mới...")
            from .ai_tagger import tag_newly_downloaded_assets

            tagged = tag_newly_downloaded_assets("sfx", downloaded)
        else:
            catalog.scan_and_merge_catalog()

    on_progress(1.0, f"Xong: +{len(downloaded)} SFX mới")
    return {
        "source": "audibleatlas",
        "downloaded": downloaded,
        "added_count": len(downloaded),
        "skipped": skipped,
        "tagged_count": tagged,
        "errors": errors,
    }
