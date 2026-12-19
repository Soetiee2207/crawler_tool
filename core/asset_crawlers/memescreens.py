"""Crawler for green-screen & reaction video memes from memescreens.com."""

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

MEMESCREENS_BASE = "https://memescreens.com"
MEMESCREENS_CDN = "https://media.memescreens.com"
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"

CATEGORY_DIR_MAP = {
    "funny": "cười",
    "reactions": "phản_ứng",
    "effects": "hiệu_ứng",
    "animals": "động_vật",
    "gaming": "game",
    "anime": "anime",
    "people": "nhân_vật",
}


class MemeScreensCrawlOptions(BaseModel):
    sort: Literal["trending", "newest", "popular"] = "trending"
    category: str = ""
    query: str = ""
    limit: int = Field(20, ge=1, le=200)
    pages: int = Field(3, ge=1, le=15)
    max_duration: float = Field(12.0, ge=1.0, le=60.0)
    min_upvotes: int = Field(0, ge=0)
    skip_existing: bool = True
    auto_tag_ai: bool = True


def _safe_slug(name: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9_-]+", "-", name).strip("-").lower()
    return s[:70] or "meme"


def _build_browse_url(opts: MemeScreensCrawlOptions, page: int) -> str:
    params: dict[str, str | int] = {"sort": opts.sort, "page": page}
    if opts.category.strip():
        params["category"] = opts.category.strip()
    if opts.query.strip():
        params["q"] = opts.query.strip()
    return f"{MEMESCREENS_BASE}/browse?{urlencode(params)}"


def parse_memescreens_html(html: str) -> list[dict]:
    """Extract clip metadata objects from memescreens.com HTML page."""
    stream = extract_next_f_stream(html) or html
    items: list[dict] = []
    seen_slugs: set[str] = set()
    for obj in iter_json_objects(stream, '"file_key"'):
        file_key = str(obj.get("file_key") or "").strip()
        slug = str(obj.get("slug") or "").strip()
        if not file_key or not file_key.lower().endswith((".mp4", ".webm", ".mov", ".gif")):
            continue
        if slug in seen_slugs:
            continue
        seen_slugs.add(slug or file_key)
        items.append({
            "id": str(obj.get("id") or slug or file_key),
            "title": str(obj.get("title") or slug or Path(file_key).stem).strip(),
            "slug": slug or _safe_slug(Path(file_key).stem),
            "description": str(obj.get("description") or "").strip(),
            "category": str(obj.get("category") or "").strip(),
            "tags": str(obj.get("tags") or "").strip(),
            "file_key": file_key,
            "duration": float(obj.get("duration_seconds") or 0.0),
            "upvotes": int(obj.get("upvote_count") or 0),
            "url": f"{MEMESCREENS_CDN}/{file_key.lstrip('/')}",
        })
    return items


def _existing_stems(base: Path) -> set[str]:
    if not base.exists():
        return set()
    stems: set[str] = set()
    for p in base.rglob("*"):
        if p.is_file() and p.suffix.lower() in media.KINDS["memes"][1]:
            stems.add(p.stem.lower())
    return stems


def crawl_memescreens(
    opts: MemeScreensCrawlOptions,
    on_progress: Callable[[float, str], None] = lambda f, m: None,
) -> dict:
    """Fetch and download filtered memes from memescreens.com into materials/meme_video/."""
    base = media.MATERIALS_DIR / media.KINDS["memes"][0]
    base.mkdir(parents=True, exist_ok=True)
    existing = _existing_stems(base)

    candidates: list[dict] = []
    seen_urls: set[str] = set()
    headers = {"User-Agent": USER_AGENT}
    with httpx.Client(timeout=25, follow_redirects=True, headers=headers) as client:
        for page in range(1, opts.pages + 1):
            url = _build_browse_url(opts, page)
            on_progress(0.05 + 0.15 * (page / opts.pages), f"Đang quét memescreens trang {page}/{opts.pages}...")
            try:
                resp = client.get(url)
                resp.raise_for_status()
            except Exception as e:
                log.warning("Lỗi tải %s: %s", url, e)
                continue
            parsed = parse_memescreens_html(resp.text)
            if not parsed:
                break
            for item in parsed:
                if item["url"] in seen_urls:
                    continue
                seen_urls.add(item["url"])
                if item["duration"] > 0 and item["duration"] > opts.max_duration:
                    continue
                if item["upvotes"] < opts.min_upvotes:
                    continue
                candidates.append(item)
                if len(candidates) >= opts.limit * 2:
                    break
            if len(candidates) >= opts.limit * 2:
                break

        downloaded: list[dict] = []
        skipped = 0
        errors: list[str] = []

        with tempfile.TemporaryDirectory(prefix="ms_dl_") as tmpdir:
            tmp_dir = Path(tmpdir)
            for idx, item in enumerate(candidates):
                if len(downloaded) >= opts.limit:
                    break
                slug = _safe_slug(item["slug"])
                if opts.skip_existing and slug.lower() in existing:
                    skipped += 1
                    continue

                on_progress(
                    0.22 + 0.55 * (len(downloaded) / max(1, opts.limit)),
                    f"Tải meme ({len(downloaded) + 1}/{opts.limit}): {item['title'][:40]}",
                )
                ext = Path(item["file_key"]).suffix.lower() or ".mp4"
                tmp_file = tmp_dir / f"{slug}{ext}"
                try:
                    with client.stream("GET", item["url"]) as r:
                        r.raise_for_status()
                        with tmp_file.open("wb") as f:
                            for chunk in r.iter_bytes(65536):
                                f.write(chunk)
                    info = media.probe(tmp_file)
                    if info["duration"] > opts.max_duration:
                        tmp_file.unlink(missing_ok=True)
                        continue
                except Exception as e:
                    errors.append(f"{item['title']}: {e}")
                    tmp_file.unlink(missing_ok=True)
                    continue

                folder_name = CATEGORY_DIR_MAP.get(item["category"].lower(), _safe_slug(item["category"] or "thịnh_hành"))
                dest_dir = base / folder_name
                dest_dir.mkdir(parents=True, exist_ok=True)
                dest = dest_dir / f"{slug}{ext}"
                shutil.move(str(tmp_file), str(dest))
                existing.add(slug.lower())

                rel_path = dest.relative_to(base).as_posix()
                downloaded.append({
                    "file_path": rel_path,
                    "title": item["title"],
                    "tags": item["tags"],
                    "description": item["description"],
                    "category": item["category"],
                    "duration": round(float(info["duration"]), 2),
                    "has_audio": bool(info.get("has_audio", False)),
                })

    tagged = 0
    if downloaded:
        on_progress(0.82, "Cập nhật catalog...")
        if opts.auto_tag_ai:
            on_progress(0.86, f"AI đang gán metadata cho {len(downloaded)} meme mới...")
            from .ai_tagger import tag_newly_downloaded_assets

            tagged = tag_newly_downloaded_assets("memes", downloaded)
        else:
            catalog.scan_and_merge_catalog()

    on_progress(1.0, f"Xong: +{len(downloaded)} meme mới")
    return {
        "source": "memescreens",
        "downloaded": downloaded,
        "added_count": len(downloaded),
        "skipped": skipped,
        "tagged_count": tagged,
        "errors": errors,
    }
