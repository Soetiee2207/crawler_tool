"""Cấu hình cục bộ của ứng dụng (lưu ở config.json tại thư mục gốc dự án)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal

from pydantic import BaseModel

from . import PROJECT_ROOT

CONFIG_PATH = PROJECT_ROOT / "config.json"


class AppConfig(BaseModel):
    watermark_text: str = ""
    encoder: Literal["auto", "nvenc", "cpu"] = "auto"
    ai_model: str = "gemini-4-hydrogen-low"
    ai_effort: Literal["low", "medium", "high"] = "low"
    ai_timeout: int = 90
    default_theme: Literal["light", "dark"] = "light"
    auto_ducking: bool = False
    default_voice: str = ""
    anti_dup_enabled: bool = True
    anti_dup_hflip: bool = False


def load_config(path: Path = CONFIG_PATH) -> AppConfig:
    if not path.exists():
        cfg = AppConfig()
        save_config(cfg, path)
        return cfg
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return AppConfig.model_validate(data)
    except Exception:
        return AppConfig()


def save_config(cfg: AppConfig, path: Path = CONFIG_PATH) -> AppConfig:
    path.write_text(json.dumps(cfg.model_dump(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return cfg
