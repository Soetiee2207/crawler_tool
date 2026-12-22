"""Workspace paths isolated under workspace/affiliate/."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from core import PROJECT_ROOT

WORKSPACE_DIR = PROJECT_ROOT / "workspace" / "affiliate"
PRODUCTS_DIR = WORKSPACE_DIR / "products"
DB_PATH = WORKSPACE_DIR / "affiliate.db"


def safe_product_id(product_id: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9_-]+", "_", (product_id or "").strip()).strip("_")
    if not clean:
        raise ValueError("product_id không hợp lệ")
    return clean[:64]


@dataclass(frozen=True)
class ProductPaths:
    product_id: str
    root: Path
    source_json: Path
    script_draft_json: Path
    media_dir: Path
    manifest_json: Path
    reference_pending_dir: Path
    approved_broll_dir: Path
    review_images_dir: Path
    proofs_dir: Path
    outputs_dir: Path

    def ensure_dirs(self) -> None:
        for d in (
            self.root,
            self.media_dir,
            self.reference_pending_dir,
            self.approved_broll_dir,
            self.review_images_dir,
            self.proofs_dir,
            self.outputs_dir,
        ):
            d.mkdir(parents=True, exist_ok=True)


def get_product_paths(product_id: str, base_dir: Path | None = None) -> ProductPaths:
    pid = safe_product_id(product_id)
    products_root = (base_dir / "products") if base_dir is not None else PRODUCTS_DIR
    root = products_root / pid
    media_dir = root / "media"
    return ProductPaths(
        product_id=pid,
        root=root,
        source_json=root / "product_source.json",
        script_draft_json=root / "script_draft.json",
        media_dir=media_dir,
        manifest_json=media_dir / "vault_manifest.json",
        reference_pending_dir=media_dir / "reference_pending",
        approved_broll_dir=media_dir / "approved_broll",
        review_images_dir=media_dir / "review_images",
        proofs_dir=media_dir / "proofs",
        outputs_dir=root / "outputs",
    )
