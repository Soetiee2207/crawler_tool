"""Pydantic models for Affiliate media_vault manifest."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

VaultStatus = Literal["pending", "contacted", "approved", "rejected", "self_shot"]
SourceType = Literal["crawled", "self_shot", "shop_review"]
MediaType = Literal["video", "image"]


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


class VaultVideoItem(BaseModel):
    video_id: str
    source_type: SourceType = "crawled"
    source_url: str | None = None
    creator_handle: str = ""
    caption: str = ""
    duration: float = 0.0
    width: int = 0
    height: int = 0
    fetched_at: str = Field(default_factory=now_iso)
    sha256_hash: str
    status: VaultStatus = "pending"
    file_rel_path: str
    thumb_rel_path: str | None = None
    contacted_at: str | None = None
    approved_at: str | None = None
    rejected_at: str | None = None
    permission_note: str = ""
    permission_proof_path: str | None = None
    trim_ranges: list[tuple[float, float]] = Field(default_factory=list)
    mute_audio: bool = True
    media_type: MediaType = "video"
    review_id: str | None = None
    review_text: str = ""
    review_rating: int | None = None
    selected_for_render: bool = True


class VaultManifest(BaseModel):
    schema_version: Literal["1.0"] = "1.0"
    product_id: str
    updated_at: str = Field(default_factory=now_iso)
    items: list[VaultVideoItem] = Field(default_factory=list)


def load_manifest(path: Path, product_id: str) -> VaultManifest:
    if not path.exists():
        return VaultManifest(product_id=product_id)
    data = path.read_text(encoding="utf-8")
    return VaultManifest.model_validate_json(data)


def save_manifest(manifest: VaultManifest, path: Path) -> VaultManifest:
    manifest.updated_at = now_iso()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(manifest.model_dump_json(indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)
    return manifest
