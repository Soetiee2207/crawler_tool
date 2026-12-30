"""Domain-agnostic editable prompt template store with safe {{placeholder}} rendering."""

from __future__ import annotations

import json
import re
import threading
import time
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from . import PROJECT_ROOT

DEFAULT_STORE_PATH = PROJECT_ROOT / "data" / "prompt_templates.json"

_PLACEHOLDER_RE = re.compile(r"\{\{([a-zA-Z0-9_]+)\}\}")
_ID_SAFE_RE = re.compile(r"[^a-zA-Z0-9_-]+")
_LOCK = threading.RLock()

TemplateStage = Literal["pass1", "pass2", "style"]


class PromptTemplate(BaseModel):
    id: str
    scope: str
    stage: TemplateStage = "pass1"
    name: str
    description: str = ""
    placeholders: list[str] = Field(default_factory=list)
    content: str
    is_builtin: bool = True
    is_customized: bool = False
    updated_at: float | None = None


class _StoredOverride(BaseModel):
    name: str | None = None
    description: str | None = None
    content: str
    updated_at: float = Field(default_factory=time.time)


class _StoredPayload(BaseModel):
    version: int = 1
    overrides: dict[str, _StoredOverride] = Field(default_factory=dict)
    custom: list[PromptTemplate] = Field(default_factory=list)


_DEFAULTS_BY_SCOPE: dict[str, list[PromptTemplate]] = {}
_DEFAULTS_BY_ID: dict[str, PromptTemplate] = {}


def register_defaults(scope: str, templates: list[PromptTemplate]) -> None:
    """Register built-in prompt templates for a pipeline scope."""
    with _LOCK:
        cleaned: list[PromptTemplate] = []
        for tpl in templates:
            item = tpl.model_copy(update={"scope": scope, "is_builtin": True, "is_customized": False})
            cleaned.append(item)
            _DEFAULTS_BY_ID[item.id] = item
        _DEFAULTS_BY_SCOPE[scope] = cleaned


def _load_store(store_path: Path = DEFAULT_STORE_PATH) -> _StoredPayload:
    if not store_path.exists():
        return _StoredPayload()
    try:
        raw = json.loads(store_path.read_text(encoding="utf-8"))
        return _StoredPayload.model_validate(raw)
    except Exception:
        return _StoredPayload()


def _save_store(payload: _StoredPayload, store_path: Path = DEFAULT_STORE_PATH) -> None:
    store_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = store_path.with_suffix(".tmp")
    tmp.write_text(payload.model_dump_json(indent=2) + "\n", encoding="utf-8")
    tmp.replace(store_path)


def _merge_builtin(tpl: PromptTemplate, override: _StoredOverride | None) -> PromptTemplate:
    if override is None:
        return tpl.model_copy(update={"is_builtin": True, "is_customized": False})
    return tpl.model_copy(
        update={
            "name": override.name if override.name is not None else tpl.name,
            "description": override.description if override.description is not None else tpl.description,
            "content": override.content,
            "is_builtin": True,
            "is_customized": True,
            "updated_at": override.updated_at,
        }
    )


def list_templates(
    scope: str | None = None,
    *,
    stage: TemplateStage | None = None,
    store_path: Path = DEFAULT_STORE_PATH,
) -> list[PromptTemplate]:
    with _LOCK:
        stored = _load_store(store_path)
        items: list[PromptTemplate] = []

        scopes = [scope] if scope else list(_DEFAULTS_BY_SCOPE.keys())
        for sc in scopes:
            for tpl in _DEFAULTS_BY_SCOPE.get(sc, []):
                merged = _merge_builtin(tpl, stored.overrides.get(tpl.id))
                if stage is None or merged.stage == stage:
                    items.append(merged)

        for custom in stored.custom:
            if scope and custom.scope != scope:
                continue
            if stage and custom.stage != stage:
                continue
            items.append(custom.model_copy(update={"is_builtin": False, "is_customized": True}))

        return items


def get_template(template_id: str, *, store_path: Path = DEFAULT_STORE_PATH) -> PromptTemplate:
    with _LOCK:
        stored = _load_store(store_path)
        if template_id in _DEFAULTS_BY_ID:
            return _merge_builtin(_DEFAULTS_BY_ID[template_id], stored.overrides.get(template_id))
        for custom in stored.custom:
            if custom.id == template_id:
                return custom.model_copy(update={"is_builtin": False, "is_customized": True})
        raise KeyError(f"Không tìm thấy mẫu kịch bản: {template_id}")


def get_template_content(template_id: str, *, store_path: Path = DEFAULT_STORE_PATH) -> str:
    return get_template(template_id, store_path=store_path).content


def render_string(template: str, values: dict[str, str]) -> str:
    """Replace {{key}} tokens safely without touching single braces used in JSON examples."""

    def _repl(match: re.Match[str]) -> str:
        key = match.group(1)
        if key in values:
            return str(values[key])
        return match.group(0)

    return _PLACEHOLDER_RE.sub(_repl, template)


def render_template(
    template_id: str,
    values: dict[str, str],
    *,
    store_path: Path = DEFAULT_STORE_PATH,
) -> str:
    return render_string(get_template_content(template_id, store_path=store_path), values)


def update_template(
    template_id: str,
    *,
    content: str,
    name: str | None = None,
    description: str | None = None,
    store_path: Path = DEFAULT_STORE_PATH,
) -> PromptTemplate:
    clean_content = content.strip()
    if not clean_content:
        raise ValueError("Nội dung mẫu kịch bản không được để trống")

    with _LOCK:
        stored = _load_store(store_path)
        now = time.time()

        if template_id in _DEFAULTS_BY_ID:
            base = _DEFAULTS_BY_ID[template_id]
            clean_name = name.strip() if isinstance(name, str) and name.strip() else base.name
            clean_desc = description.strip() if isinstance(description, str) else base.description
            if (
                clean_content == base.content.strip()
                and clean_name == base.name
                and clean_desc == base.description
            ):
                stored.overrides.pop(template_id, None)
                _save_store(stored, store_path)
                return base.model_copy(update={"is_builtin": True, "is_customized": False})

            override = _StoredOverride(
                name=clean_name,
                description=clean_desc,
                content=clean_content,
                updated_at=now,
            )
            stored.overrides[template_id] = override
            _save_store(stored, store_path)
            return _merge_builtin(base, override)

        for idx, custom in enumerate(stored.custom):
            if custom.id == template_id:
                updated = custom.model_copy(
                    update={
                        "name": name.strip() if isinstance(name, str) and name.strip() else custom.name,
                        "description": description.strip() if isinstance(description, str) else custom.description,
                        "content": clean_content,
                        "is_builtin": False,
                        "is_customized": True,
                        "updated_at": now,
                    }
                )
                stored.custom[idx] = updated
                _save_store(stored, store_path)
                return updated

        raise KeyError(f"Không tìm thấy mẫu kịch bản: {template_id}")


def create_template(
    *,
    scope: str,
    stage: TemplateStage = "pass1",
    name: str,
    content: str,
    description: str = "",
    placeholders: list[str] | None = None,
    template_id: str | None = None,
    store_path: Path = DEFAULT_STORE_PATH,
) -> PromptTemplate:
    clean_scope = scope.strip().lower()
    clean_name = name.strip()
    clean_content = content.strip()
    if not clean_scope:
        raise ValueError("Thiếu scope cho mẫu kịch bản")
    if not clean_name:
        raise ValueError("Tên mẫu kịch bản không được để trống")
    if not clean_content:
        raise ValueError("Nội dung mẫu kịch bản không được để trống")

    with _LOCK:
        stored = _load_store(store_path)
        existing_ids = set(_DEFAULTS_BY_ID.keys()) | {c.id for c in stored.custom}
        raw_id = (template_id or f"{clean_scope}_{stage}_{int(time.time() * 1000)}").strip().lower()
        safe_id = _ID_SAFE_RE.sub("_", raw_id).strip("_") or f"{clean_scope}_custom"
        cand = safe_id
        n = 1
        while cand in existing_ids:
            n += 1
            cand = f"{safe_id}_{n}"

        default_placeholders = placeholders
        if default_placeholders is None:
            default_placeholders = sorted(set(_PLACEHOLDER_RE.findall(clean_content)))

        tpl = PromptTemplate(
            id=cand,
            scope=clean_scope,
            stage=stage,
            name=clean_name,
            description=description.strip(),
            placeholders=default_placeholders,
            content=clean_content,
            is_builtin=False,
            is_customized=True,
            updated_at=time.time(),
        )
        stored.custom.append(tpl)
        _save_store(stored, store_path)
        return tpl


def reset_template(template_id: str, *, store_path: Path = DEFAULT_STORE_PATH) -> PromptTemplate:
    with _LOCK:
        if template_id not in _DEFAULTS_BY_ID:
            raise KeyError(f"Chỉ có thể khôi phục mẫu mặc định: {template_id}")
        stored = _load_store(store_path)
        if template_id in stored.overrides:
            stored.overrides.pop(template_id, None)
            _save_store(stored, store_path)
        return _DEFAULTS_BY_ID[template_id].model_copy(update={"is_builtin": True, "is_customized": False})


def delete_template(template_id: str, *, store_path: Path = DEFAULT_STORE_PATH) -> None:
    with _LOCK:
        if template_id in _DEFAULTS_BY_ID:
            raise ValueError("Không thể xóa mẫu mặc định (hãy dùng Khôi phục mặc định).")
        stored = _load_store(store_path)
        before = len(stored.custom)
        stored.custom = [c for c in stored.custom if c.id != template_id]
        if len(stored.custom) == before:
            raise KeyError(f"Không tìm thấy mẫu tự tạo: {template_id}")
        _save_store(stored, store_path)
