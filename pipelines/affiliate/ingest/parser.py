"""Dual-source ingestion (Threads insights + TikTok Shop facts/reviews) -> product_source.json."""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from ..paths import get_product_paths, safe_product_id
from .sanitizer_pii import sanitize_review_record, strip_pii_text


def _now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


class ReviewMediaCandidate(BaseModel):
    url: str
    media_type: Literal["video", "image"] = "image"
    poster_url: str | None = None
    width: int | None = None
    height: int | None = None
    duration: float | None = None
    downloaded_id: str | None = None


class ShopReviewRecord(BaseModel):
    review_id: str
    reviewer_name: str = ""
    reviewer_handle: str = ""
    rating: int | None = None
    sku_info: str = ""
    text: str = ""
    created_at: str = ""
    media: list[ReviewMediaCandidate] = Field(default_factory=list)


class ReviewMediaItem(BaseModel):
    id: str
    review_id: str = ""
    author_name: str = ""
    author_handle: str = ""
    rating: int | None = None
    review_text: str = ""
    media_type: Literal["video", "image"] = "image"
    source_url: str
    poster_url: str = ""
    local_path: str = ""
    vault_video_id: str = ""
    status: Literal["remote", "downloaded", "failed"] = "remote"
    selected_as_broll: bool = False
    permission_noted: bool = False
    error: str = ""


class ProductSource(BaseModel):
    schema_version: Literal["1.0"] = "1.0"
    product_id: str
    product_name: str
    confirmed_price_today: str = ""
    shop_url: str = ""
    source_url: str = ""
    threads_notes: list[str] = Field(default_factory=list)
    shop_facts: list[str] = Field(default_factory=list)
    shop_reviews: list[str] = Field(default_factory=list)
    structured_reviews: list[ShopReviewRecord] = Field(default_factory=list)
    review_media: list[ReviewMediaItem] = Field(default_factory=list)
    updated_at: str = Field(default_factory=_now_iso)


class ExtensionMediaInput(BaseModel):
    type: Literal["video", "image"] = "image"
    url: str
    poster_url: str = ""


class ExtensionReviewInput(BaseModel):
    review_id: str = ""
    author_name: str = ""
    author_handle: str = ""
    rating: int | None = None
    text: str = ""
    media: list[ExtensionMediaInput] = Field(default_factory=list)


class ExtensionImportPayload(BaseModel):
    product_id: str = ""
    product_url: str = ""
    product_name: str = ""
    confirmed_price_today: str = ""
    shop_facts: list[str] = Field(default_factory=list)
    reviews: list[ExtensionReviewInput] = Field(default_factory=list)


class ManualIngestRequest(BaseModel):
    product_name: str = ""
    confirmed_price_today: str = ""
    threads_raw_text: str = ""
    shop_raw_text: str = ""
    reviews_raw_text: str = ""


class ReceiverIngestPayload(BaseModel):
    product_id: str
    product_name: str = ""
    source_kind: Literal["threads", "tiktok_shop"] = "tiktok_shop"
    confirmed_price_today: str = ""
    shop_url: str = ""
    raw_text: str = ""
    shop_facts: list[str] = Field(default_factory=list)
    items: list[dict] = Field(default_factory=list)
    structured_reviews: list[dict] = Field(default_factory=list)


def _split_clean_lines(raw_text: str) -> list[str]:
    out: list[str] = []
    for line in (raw_text or "").splitlines():
        s = strip_pii_text(line)
        if len(s) >= 4:
            out.append(s)
    return out


def load_product_source(product_id: str, *, base_dir: Path | None = None) -> ProductSource | None:
    paths = get_product_paths(product_id, base_dir=base_dir)
    if not paths.source_json.exists():
        return None
    return ProductSource.model_validate_json(paths.source_json.read_text(encoding="utf-8"))


def save_product_source(src: ProductSource, *, base_dir: Path | None = None) -> ProductSource:
    paths = get_product_paths(src.product_id, base_dir=base_dir)
    paths.ensure_dirs()
    src.updated_at = _now_iso()
    tmp = paths.source_json.with_suffix(".tmp")
    tmp.write_text(src.model_dump_json(indent=2) + "\n", encoding="utf-8")
    tmp.replace(paths.source_json)
    return src


def _merge_structured_reviews(
    existing: list[ShopReviewRecord],
    incoming: list[ShopReviewRecord],
    max_items: int = 80,
) -> list[ShopReviewRecord]:
    by_id: dict[str, ShopReviewRecord] = {r.review_id: r for r in existing}
    ordered_ids = [r.review_id for r in existing]
    for rev in incoming:
        if rev.review_id in by_id:
            prev = by_id[rev.review_id]
            seen_urls = {m.url for m in prev.media}
            merged_media = list(prev.media)
            for m in rev.media:
                if m.url not in seen_urls:
                    merged_media.append(m)
                    seen_urls.add(m.url)
            by_id[rev.review_id] = prev.model_copy(
                update={
                    "reviewer_name": rev.reviewer_name or prev.reviewer_name,
                    "reviewer_handle": rev.reviewer_handle or prev.reviewer_handle,
                    "rating": rev.rating if rev.rating is not None else prev.rating,
                    "sku_info": rev.sku_info or prev.sku_info,
                    "text": rev.text or prev.text,
                    "created_at": rev.created_at or prev.created_at,
                    "media": merged_media,
                }
            )
        else:
            by_id[rev.review_id] = rev
            ordered_ids.append(rev.review_id)
    return [by_id[rid] for rid in ordered_ids[:max_items]]


def _parse_incoming_structured_reviews(raw_items: list[dict]) -> list[ShopReviewRecord]:
    parsed: list[ShopReviewRecord] = []
    for idx, raw in enumerate(raw_items or []):
        if not isinstance(raw, dict):
            continue
        rid = str(raw.get("review_id") or raw.get("id") or f"bm_rev_{idx + 1}").strip()[:64]
        reviewer_name = str(raw.get("reviewer_name") or raw.get("author_name") or "").strip()[:80]
        reviewer_handle = str(raw.get("reviewer_handle") or raw.get("username") or "").strip()[:80]
        if reviewer_handle and not reviewer_handle.startswith("@") and " " not in reviewer_handle:
            reviewer_handle = f"@{reviewer_handle}"
        rating_raw = raw.get("rating")
        rating: int | None = None
        if rating_raw is not None:
            try:
                rating = max(1, min(5, int(rating_raw)))
            except (TypeError, ValueError):
                rating = None
        text = strip_pii_text(str(raw.get("text") or raw.get("content") or ""))
        sku_info = strip_pii_text(str(raw.get("sku_info") or ""))[:120]
        created_at = str(raw.get("created_at") or "").strip()[:40]
        media_list: list[ReviewMediaCandidate] = []
        seen_urls: set[str] = set()
        for m in raw.get("media") or []:
            if not isinstance(m, dict):
                continue
            url = str(m.get("url") or "").strip()
            if not url.startswith(("http://", "https://")) or url in seen_urls:
                continue
            seen_urls.add(url)
            mtype = "video" if str(m.get("media_type") or m.get("type") or "").lower() == "video" else "image"
            poster = str(m.get("poster_url") or m.get("poster") or "").strip() or None
            if poster and not poster.startswith(("http://", "https://")):
                poster = None
            media_list.append(
                ReviewMediaCandidate(
                    url=url,
                    media_type=mtype,
                    poster_url=poster,
                )
            )
        if not text and not media_list:
            continue
        parsed.append(
            ShopReviewRecord(
                review_id=rid,
                reviewer_name=reviewer_name,
                reviewer_handle=reviewer_handle,
                rating=rating,
                sku_info=sku_info,
                text=text,
                created_at=created_at,
                media=media_list,
            )
        )
    return parsed


def ingest_manual(
    product_id: str,
    req: ManualIngestRequest,
    *,
    base_dir: Path | None = None,
) -> ProductSource:
    existing = load_product_source(product_id, base_dir=base_dir)
    name = (req.product_name or (existing.product_name if existing else product_id)).strip()
    price = (req.confirmed_price_today or (existing.confirmed_price_today if existing else "")).strip()

    threads_notes = _split_clean_lines(req.threads_raw_text) or (existing.threads_notes if existing else [])
    shop_facts = _split_clean_lines(req.shop_raw_text) or (existing.shop_facts if existing else [])
    shop_reviews = _split_clean_lines(req.reviews_raw_text) or (existing.shop_reviews if existing else [])

    src = ProductSource(
        product_id=product_id,
        product_name=name,
        confirmed_price_today=price,
        shop_url=existing.shop_url if existing else "",
        source_url=existing.source_url if existing else "",
        threads_notes=threads_notes[:30],
        shop_facts=shop_facts[:30],
        shop_reviews=shop_reviews[:30],
        structured_reviews=existing.structured_reviews if existing else [],
        review_media=existing.review_media if existing else [],
    )
    return save_product_source(src, base_dir=base_dir)


def ingest_from_receiver(payload: ReceiverIngestPayload, *, base_dir: Path | None = None) -> ProductSource:
    existing = load_product_source(payload.product_id, base_dir=base_dir)
    name = (payload.product_name or (existing.product_name if existing else payload.product_id)).strip()
    price = (payload.confirmed_price_today or (existing.confirmed_price_today if existing else "")).strip()
    shop_url = (payload.shop_url or (existing.shop_url if existing else "")).strip()

    threads_notes = list(existing.threads_notes) if existing else []
    shop_facts = list(existing.shop_facts) if existing else []
    shop_reviews = list(existing.shop_reviews) if existing else []
    structured_reviews = list(existing.structured_reviews) if existing else []

    raw_lines = _split_clean_lines(payload.raw_text)
    cleaned_items = [sanitize_review_record(x) for x in payload.items]
    item_texts = [
        strip_pii_text(str(x.get("text") or x.get("content") or ""))
        for x in cleaned_items
        if str(x.get("text") or x.get("content") or "").strip()
    ]

    if payload.source_kind == "threads":
        for line in raw_lines + item_texts:
            if line and line not in threads_notes:
                threads_notes.append(line)
    else:
        for line in [strip_pii_text(x) for x in payload.shop_facts] + raw_lines:
            if line and len(line) >= 4 and line not in shop_facts:
                shop_facts.append(line)
        for line in item_texts:
            if line and line not in shop_reviews:
                shop_reviews.append(line)
        incoming_structured = _parse_incoming_structured_reviews(payload.structured_reviews)
        if incoming_structured:
            structured_reviews = _merge_structured_reviews(structured_reviews, incoming_structured)
            for rev in incoming_structured:
                if rev.text and len(rev.text) >= 4 and rev.text not in shop_reviews:
                    shop_reviews.append(rev.text)

    src = ProductSource(
        product_id=payload.product_id,
        product_name=name,
        confirmed_price_today=price,
        shop_url=shop_url,
        source_url=shop_url or (existing.source_url if existing else ""),
        threads_notes=threads_notes[:30],
        shop_facts=shop_facts[:30],
        shop_reviews=shop_reviews[:30],
        structured_reviews=structured_reviews,
        review_media=existing.review_media if existing else [],
    )
    return save_product_source(src, base_dir=base_dir)


def _slugify_product_id(name: str, url: str) -> str:
    m = re.search(r"/product/(\d{6,24})", url or "")
    if m:
        return safe_product_id(f"tt_{m.group(1)[-10:]}")
    raw = re.sub(r"[^a-zA-Z0-9]+", "_", (name or "").lower()).strip("_")[:28]
    digest = hashlib.sha1(f"{name}|{url}".encode("utf-8")).hexdigest()[:6]
    return safe_product_id(f"{raw}_{digest}" if raw else f"sp_{digest}")


def _media_item_id(url: str) -> str:
    return f"rm_{hashlib.sha1(url.encode('utf-8')).hexdigest()[:12]}"


def import_from_extension(
    payload: ExtensionImportPayload,
    *,
    matched_product_id: str | None = None,
    base_dir: Path | None = None,
) -> tuple[ProductSource, bool]:
    """Import product info, reviews & review_media from the local Chrome Extension.

    Returns (ProductSource, created_flag).
    """
    raw_pid = (payload.product_id or "").strip()
    if raw_pid:
        pid = safe_product_id(raw_pid)
        created = load_product_source(pid, base_dir=base_dir) is None
    elif matched_product_id:
        pid = safe_product_id(matched_product_id)
        created = False
    else:
        pid = _slugify_product_id(payload.product_name, payload.product_url)
        created = load_product_source(pid, base_dir=base_dir) is None

    existing = load_product_source(pid, base_dir=base_dir)
    clean_url = (payload.product_url or "").strip()
    name = (payload.product_name or (existing.product_name if existing else pid)).strip()[:160]
    price = (payload.confirmed_price_today or (existing.confirmed_price_today if existing else "")).strip()[:60]
    final_url = clean_url or (existing.source_url or existing.shop_url if existing else "")

    threads_notes = list(existing.threads_notes) if existing else []
    shop_facts = list(existing.shop_facts) if existing else []
    shop_reviews = list(existing.shop_reviews) if existing else []
    structured_reviews = list(existing.structured_reviews) if existing else []

    for f in payload.shop_facts:
        cf = strip_pii_text(f).strip()
        if len(cf) >= 4 and cf not in shop_facts:
            shop_facts.append(cf[:200])

    # Merge review_media by source_url preserving already downloaded state
    media_by_url: dict[str, ReviewMediaItem] = {
        m.source_url: m for m in (existing.review_media if existing else [])
    }
    media_order: list[str] = [m.source_url for m in (existing.review_media if existing else [])]

    incoming_structured: list[ShopReviewRecord] = []
    for idx, rev in enumerate(payload.reviews):
        rid = (rev.review_id or f"ext_rev_{idx + 1}").strip()[:64]
        author_name = (rev.author_name or "").strip()[:80]
        author_handle = (rev.author_handle or "").strip()[:80]
        if author_handle and not author_handle.startswith("@") and " " not in author_handle:
            author_handle = f"@{author_handle}"
        rating = max(1, min(5, int(rev.rating))) if rev.rating is not None else None
        clean_text = strip_pii_text(rev.text)[:800]

        if clean_text and len(clean_text) >= 4 and clean_text not in shop_reviews:
            shop_reviews.append(clean_text)

        cand_list: list[ReviewMediaCandidate] = []
        for m in rev.media:
            m_url = (m.url or "").strip()
            if not m_url.startswith(("http://", "https://")):
                continue
            poster = (m.poster_url or "").strip()
            if poster and not poster.startswith(("http://", "https://")):
                poster = ""
            cand_list.append(
                ReviewMediaCandidate(
                    url=m_url,
                    media_type=m.type,
                    poster_url=poster or None,
                )
            )
            if m_url in media_by_url:
                prev = media_by_url[m_url]
                media_by_url[m_url] = prev.model_copy(
                    update={
                        "author_name": prev.author_name or author_name,
                        "author_handle": prev.author_handle or author_handle,
                        "rating": prev.rating if prev.rating is not None else rating,
                        "review_text": prev.review_text or clean_text,
                        "poster_url": prev.poster_url or poster,
                    }
                )
            else:
                media_by_url[m_url] = ReviewMediaItem(
                    id=_media_item_id(m_url),
                    review_id=rid,
                    author_name=author_name,
                    author_handle=author_handle,
                    rating=rating,
                    review_text=clean_text,
                    media_type=m.type,
                    source_url=m_url,
                    poster_url=poster,
                )
                media_order.append(m_url)

        if clean_text or cand_list:
            incoming_structured.append(
                ShopReviewRecord(
                    review_id=rid,
                    reviewer_name=author_name,
                    reviewer_handle=author_handle,
                    rating=rating,
                    text=clean_text,
                    media=cand_list,
                )
            )

    if incoming_structured:
        structured_reviews = _merge_structured_reviews(structured_reviews, incoming_structured)

    merged_media = [media_by_url[u] for u in media_order[:120]]
    src = ProductSource(
        product_id=pid,
        product_name=name,
        confirmed_price_today=price,
        shop_url=final_url,
        source_url=final_url,
        threads_notes=threads_notes[:30],
        shop_facts=shop_facts[:30],
        shop_reviews=shop_reviews[:40],
        structured_reviews=structured_reviews,
        review_media=merged_media,
    )
    return save_product_source(src, base_dir=base_dir), created


def build_bookmarklet_snippet(host_url: str = "http://127.0.0.1:8000") -> str:
    js = (
        "javascript:(()=>{const pid=prompt('Nhap ma san pham (product_id):','sp_01');"
        "if(!pid)return;"
        "const isThreads=location.hostname.includes('threads');"
        "const sel=(window.getSelection()?.toString()||'').trim();"
        "const txt=(sel||document.body.innerText||'').slice(0,5000);"
        "let price='',facts=[],revs=[];"
        "if(!isThreads){"
        "const pm=(document.body.innerText||'').match(/(?:[\\d.,]+\\s?(?:đ|₫|VND|k))/i);"
        "if(pm)price=pm[0];"
        "const cards=Array.from(document.querySelectorAll('[class*=\"review\"],[data-e2e*=\"review\"]')).slice(0,30);"
        "const seenM=new Set();"
        "cards.forEach((el,i)=>{"
        "const media=[];"
        "el.querySelectorAll('video,video source').forEach(v=>{"
        "const u=v.currentSrc||v.src||v.getAttribute('src')||'';"
        "if(/^https?:/.test(u)&&!seenM.has(u)){seenM.add(u);media.push({url:u,media_type:'video',poster_url:v.poster||null});}"
        "});"
        "el.querySelectorAll('img').forEach(im=>{"
        "const u=im.currentSrc||im.src||'';"
        "if(/^https?:/.test(u)&&!/avatar|icon|logo|emoji/i.test(u)&&(im.naturalWidth===0||im.naturalWidth>=150)&&!seenM.has(u)){"
        "seenM.add(u);media.push({url:u,media_type:'image'});}"
        "});"
        "const t=(el.innerText||'').trim().slice(0,600);"
        "if(media.length||t.length>=15){"
        "const nm=(el.querySelector('[class*=\"name\"],[class*=\"user\"],[class*=\"author\"]')?.innerText||'').trim().slice(0,60);"
        "revs.push({review_id:'bm_'+(i+1),reviewer_name:nm,text:t,media});}"
        "});"
        "}"
        f"fetch('{host_url}/api/affiliate/ingest/receive',{{"
        "method:'POST',headers:{'Content-Type':'application/json'},"
        "body:JSON.stringify({product_id:pid,product_name:document.title.slice(0,120),"
        "source_kind:isThreads?'threads':'tiktok_shop',shop_url:isThreads?'':location.href,"
        "confirmed_price_today:price,shop_facts:facts,raw_text:txt,structured_reviews:revs})})"
        ".then(r=>r.json()).then(d=>alert('Da gui vao Studio: '+d.product_id+' ('+((d.structured_reviews||[]).length)+' review)'))"
        ".catch(e=>alert('Loi gui du lieu: '+e));})();"
    )
    return re.sub(r"\s+", " ", js).strip()
