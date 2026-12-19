"""Dual-source ingestion (Threads insights + TikTok Shop facts/reviews) -> product_source.json."""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from ..paths import get_product_paths
from .sanitizer_pii import sanitize_review_record, strip_pii_text


def _now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


class ProductSource(BaseModel):
    schema_version: Literal["1.0"] = "1.0"
    product_id: str
    product_name: str
    confirmed_price_today: str = ""
    threads_notes: list[str] = Field(default_factory=list)
    shop_facts: list[str] = Field(default_factory=list)
    shop_reviews: list[str] = Field(default_factory=list)
    updated_at: str = Field(default_factory=_now_iso)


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
    raw_text: str = ""
    items: list[dict] = Field(default_factory=list)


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
        threads_notes=threads_notes[:30],
        shop_facts=shop_facts[:30],
        shop_reviews=shop_reviews[:30],
    )
    return save_product_source(src, base_dir=base_dir)


def ingest_from_receiver(payload: ReceiverIngestPayload, *, base_dir: Path | None = None) -> ProductSource:
    existing = load_product_source(payload.product_id, base_dir=base_dir)
    name = (payload.product_name or (existing.product_name if existing else payload.product_id)).strip()
    price = (payload.confirmed_price_today or (existing.confirmed_price_today if existing else "")).strip()

    threads_notes = list(existing.threads_notes) if existing else []
    shop_facts = list(existing.shop_facts) if existing else []
    shop_reviews = list(existing.shop_reviews) if existing else []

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
        for line in raw_lines:
            if line and line not in shop_facts:
                shop_facts.append(line)
        for line in item_texts:
            if line and line not in shop_reviews:
                shop_reviews.append(line)

    src = ProductSource(
        product_id=payload.product_id,
        product_name=name,
        confirmed_price_today=price,
        threads_notes=threads_notes[:30],
        shop_facts=shop_facts[:30],
        shop_reviews=shop_reviews[:30],
    )
    return save_product_source(src, base_dir=base_dir)


def build_bookmarklet_snippet(host_url: str = "http://127.0.0.1:8000") -> str:
    js = (
        "javascript:(()=>{const pid=prompt('Nhap ma san pham (product_id):','sp_01');"
        "if(!pid)return;"
        "const isThreads=location.hostname.includes('threads');"
        "const sel=(window.getSelection()?.toString()||'').trim();"
        "const txt=(sel||document.body.innerText||'').slice(0,5000);"
        f"fetch('{host_url}/api/affiliate/ingest/receive',{{"
        "method:'POST',headers:{'Content-Type':'application/json'},"
        "body:JSON.stringify({product_id:pid,product_name:document.title.slice(0,80),"
        "source_kind:isThreads?'threads':'tiktok_shop',raw_text:txt})})"
        ".then(r=>r.json()).then(d=>alert('Da gui vao Studio: '+d.product_id))"
        ".catch(e=>alert('Loi gui du lieu: '+e));})();"
    )
    return re.sub(r"\s+", " ", js).strip()
