"""AI auto-tagger assigning Vietnamese context metadata to newly crawled assets."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from core import ai_runner, catalog, config as app_config

log = logging.getLogger(__name__)


class TaggedAssetItem(BaseModel):
    file_path: str
    context: str = Field(description="Mô tả ngữ cảnh dùng bằng tiếng Việt ngắn gọn (5-12 từ) để AI đạo diễn chọn chính xác")
    default_duration: float | None = Field(None, description="Chỉ áp dụng cho meme: số giây khuyên dùng 2.0-4.0")
    category: Literal["transition", "reaction"] | None = Field(
        None,
        description="Chỉ áp dụng cho sfx: 'transition' nếu <= 0.45s/tiếng pop-whoosh; ngược lại 'reaction'",
    )


class TaggedAssetBatch(BaseModel):
    items: list[TaggedAssetItem]


def _build_tagging_prompt(kind: Literal["memes", "sfx"], batch: list[dict]) -> str:
    payload = json.dumps(batch, ensure_ascii=False, separators=(",", ":"))
    if kind == "memes":
        rule = (
            "Mỗi meme cần `context` tiếng Việt tự nhiên mô tả tình huống dùng (vd: 'cười bể bụng, cà khịa cực gắt', "
            "'sốc đứng hình, ngơ ngác không hiểu chuyện gì') và `default_duration` (số thập phân 2.0–4.0)."
        )
    else:
        rule = (
            "Mỗi sfx cần `context` tiếng Việt tự nhiên (vd: 'chốt câu hài, tấu hài cuối cảnh', 'tiếng pop chuyển cảnh nhanh') "
            "và `category` ('transition' nếu duration <= 0.45 hoặc âm chuyển cảnh như pop/whoosh/ting, ngược lại 'reaction')."
        )
    return (
        "Bạn là chuyên gia phân loại kho tài nguyên dựng video TikTok.\n"
        f"NHIỆM VỤ: Gán metadata tiếng Việt cho danh sách {kind} mới tải về dưới đây (TUYỆT ĐỐI KHÔNG gọi tool) "
        "và trả về đúng JSON schema.\n"
        f"QUY TẮC: {rule} Giữ nguyên chính xác `file_path` từ input.\n\n"
        f"DANH SÁCH:\n{payload}"
    )


def tag_newly_downloaded_assets(
    kind: Literal["memes", "sfx"],
    downloaded_items: list[dict],
    *,
    catalog_path: Path = catalog.CATALOG_PATH,
    batch_size: int = 20,
    runner_fn=None,
) -> int:
    """Merge new files into assets_catalog.json and let AI fill context/category/default_duration."""
    if not downloaded_items:
        return 0

    cat = catalog.scan_and_merge_catalog(catalog_path)
    cfg = app_config.load_config()
    call_ai = runner_fn or (
        lambda prompt: ai_runner.run_structured_json(
            prompt,
            TaggedAssetBatch,
            cfg,
            schema_name="asset_tagger_schema",
            preferred_key="items",
        )
    )

    tagged_map: dict[str, TaggedAssetItem] = {}
    for start in range(0, len(downloaded_items), batch_size):
        chunk = downloaded_items[start : start + batch_size]
        prompt = _build_tagging_prompt(kind, chunk)
        try:
            res = call_ai(prompt)
            for item in res.items:
                tagged_map[item.file_path] = item
        except Exception as e:
            log.warning("AI auto-tagging batch thất bại (vẫn giữ item trong catalog): %s", e)

    if not tagged_map:
        return 0

    updated = 0
    if kind == "memes":
        for m in cat.memes:
            if t := tagged_map.get(m.file_path):
                if t.context.strip():
                    m.context = t.context.strip()
                if t.default_duration is not None:
                    m.default_duration = round(max(2.0, min(4.0, float(t.default_duration))), 1)
                updated += 1
    else:
        for s in cat.sfx:
            if t := tagged_map.get(s.file_path):
                if t.context.strip():
                    s.context = t.context.strip()
                if t.category in ("transition", "reaction"):
                    s.category = t.category
                updated += 1

    catalog.save_catalog(cat, catalog_path)
    return updated
