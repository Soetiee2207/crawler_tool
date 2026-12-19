"""Generic structured JSON runner using local `agy` CLI."""

from __future__ import annotations

import hashlib
import json
import logging
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import TypeVar

from pydantic import BaseModel

from . import NO_WINDOW, PROJECT_ROOT, config as app_config

log = logging.getLogger(__name__)

SCHEMA_CACHE_DIR = PROJECT_ROOT / ".cache" / "schemas"
TMP_CACHE_DIR = PROJECT_ROOT / ".cache" / "tmp"

TModel = TypeVar("TModel", bound=BaseModel)


def _deref_schema(node, defs: dict):
    """Inline $defs/$ref for maximum `--json-schema` compatibility."""
    if isinstance(node, dict):
        if "$ref" in node:
            ref_name = node["$ref"].split("/")[-1]
            resolved = _deref_schema(defs[ref_name], defs)
            extra = {k: v for k, v in node.items() if k not in {"$ref", "description"}}
            if extra:
                resolved = {**resolved, **extra}
            return resolved
        out = {}
        for k, v in node.items():
            if k == "$defs":
                continue
            out[k] = _deref_schema(v, defs)
        return out
    if isinstance(node, list):
        return [_deref_schema(x, defs) for x in node]
    return node


def ensure_schema_file(schema_model: type[BaseModel], schema_name: str | None = None) -> Path:
    raw = schema_model.model_json_schema()
    defs = raw.get("$defs", {})
    flat = _deref_schema(raw, defs)
    name = schema_name or hashlib.sha1(schema_model.__name__.encode()).hexdigest()[:12]
    SCHEMA_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = SCHEMA_CACHE_DIR / f"{name}.json"
    path.write_text(json.dumps(flat, ensure_ascii=False, indent=2), encoding="utf-8")
    return path


def extract_json_payload(stdout: str, preferred_key: str = "scenes") -> dict:
    data = json.loads(stdout)
    if isinstance(data, dict) and isinstance(data.get("structured_output"), dict):
        return data["structured_output"]
    if isinstance(data, dict) and preferred_key in data:
        return data
    resp = data.get("response", "") if isinstance(data, dict) else ""
    m = re.search(r"\{[\s\S]*\}", resp)
    if m:
        return json.loads(m.group(0))
    raise ValueError("AI không trả về structured_output hợp lệ")


def run_structured_json(
    prompt: str,
    schema_model: type[TModel],
    cfg: app_config.AppConfig | None = None,
    *,
    schema_name: str | None = None,
    preferred_key: str = "scenes",
    attach_files: list[Path] | None = None,
) -> TModel:
    """Invoke `agy` CLI once with a Pydantic JSON schema and return validated model."""
    cfg = cfg or app_config.load_config()
    agy_bin = shutil.which("agy")
    if not agy_bin:
        raise RuntimeError("Không tìm thấy `agy` CLI trong PATH. Kiểm tra cài đặt Antigravity CLI.")

    schema_path = ensure_schema_file(schema_model, schema_name=schema_name)
    has_attachments = bool(attach_files)
    cmd = [
        agy_bin,
        "--model", cfg.ai_model,
        "--effort", cfg.ai_effort,
        "--disable-slash-commands",
    ]
    if has_attachments:
        cmd.append("--dangerously-skip-permissions")
    cmd += [
        "--output-format", "json",
        "--json-schema", str(schema_path),
        "--print-timeout", f"{cfg.ai_timeout}s",
        "--print", prompt,
    ]
    log.info(
        "Đang gọi AI Runner (%s, effort=%s, schema=%s, attachments=%d)...",
        cfg.ai_model, cfg.ai_effort, schema_model.__name__, len(attach_files or []),
    )
    TMP_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="agy_run_", dir=TMP_CACHE_DIR) as tmpdir:
        for src in attach_files or []:
            src_p = Path(src)
            if src_p.is_file():
                shutil.copy2(src_p, Path(tmpdir) / src_p.name)
        res = subprocess.run(
            cmd,
            cwd=tmpdir,
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=cfg.ai_timeout + 15,
            creationflags=NO_WINDOW,
        )
    if res.returncode != 0:
        err = (res.stderr or res.stdout or "").strip()[-800:]
        raise RuntimeError(f"agy CLI lỗi (code {res.returncode}): {err}")
    raw_plan = extract_json_payload(res.stdout, preferred_key=preferred_key)
    return schema_model.model_validate(raw_plan)
