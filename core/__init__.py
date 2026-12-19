"""Shared stable rendering and media core engine."""

from __future__ import annotations

import os
import sys
from pathlib import Path

for _stream in (sys.stdout, sys.stderr):
    if _stream is not None and hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

PROJECT_ROOT = Path(__file__).resolve().parent.parent
NO_WINDOW = 0x08000000 if os.name == "nt" else 0

# Python >=3.8 trên Windows không tìm DLL trong .venv/Scripts qua PATH; cần đăng ký để onnxruntime
# nạp được msvcp140_1.dll / vcruntime140_1.dll từ gói msvc-runtime.
if os.name == "nt":
    _scripts_dir = Path(sys.prefix) / "Scripts"
    if _scripts_dir.is_dir():
        os.add_dll_directory(str(_scripts_dir))

# VieNeu-TTS tải model ONNX từ HuggingFace; dùng cache cục bộ trong .cache/hf.
os.environ.setdefault("HF_HUB_CACHE", str(PROJECT_ROOT / ".cache" / "hf"))
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
