"""Workspace paths for Threads pipeline with safe fallback to legacy data/."""

from __future__ import annotations

import shutil
from pathlib import Path

from core import PROJECT_ROOT

WORKSPACE_DIR = PROJECT_ROOT / "workspace" / "threads"
LEGACY_DATA_DIR = PROJECT_ROOT / "data"
DEFAULT_PROFILE_DIR = PROJECT_ROOT / ".browser_profile"


def resolve_data_dir(explicit: Path | None = None) -> Path:
    """Use explicit path, else workspace/threads if initialized, else safe fallback to data/."""
    if explicit is not None:
        return explicit
    if (WORKSPACE_DIR / "threads.db").exists():
        return WORKSPACE_DIR
    if (LEGACY_DATA_DIR / "threads.db").exists() or LEGACY_DATA_DIR.exists():
        return LEGACY_DATA_DIR
    return WORKSPACE_DIR


def migrate_legacy_data(dest: Path = WORKSPACE_DIR) -> Path:
    """Optional one-time move from legacy data/ to workspace/threads/."""
    if not LEGACY_DATA_DIR.exists() or dest.resolve() == LEGACY_DATA_DIR.resolve():
        dest.mkdir(parents=True, exist_ok=True)
        return dest
    dest.mkdir(parents=True, exist_ok=True)
    for item in LEGACY_DATA_DIR.iterdir():
        target = dest / item.name
        if not target.exists():
            shutil.move(str(item), str(target))
    return dest
