"""AST & static architecture guard preventing cross-pipeline imports and core leakage."""

from __future__ import annotations

import ast
import tokenize
import unittest
from pathlib import Path

from core import PROJECT_ROOT


def _iter_py_files(folder: Path) -> list[Path]:
    if not folder.exists():
        return []
    return sorted(p for p in folder.rglob("*.py") if "__pycache__" not in p.parts)


def _imports_in_file(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    imported: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imported.add(alias.name)
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.add(node.module)
    return imported


class ArchitectureIsolationTests(unittest.TestCase):
    def test_core_contains_no_business_keywords_or_pipeline_imports(self):
        core_dir = PROJECT_ROOT / "core"
        self.assertTrue(core_dir.is_dir())
        forbidden_keywords = ("threads", "affiliate")
        for py in _iter_py_files(core_dir):
            text = py.read_text(encoding="utf-8")
            low = text.lower()
            for kw in forbidden_keywords:
                self.assertNotIn(kw, low, f"Forbidden keyword '{kw}' found in core file {py}")
            # Also verify no import from pipelines or threads_crawler
            imports = _imports_in_file(py)
            for mod in imports:
                self.assertFalse(
                    mod.startswith(("pipelines", "threads_crawler")),
                    f"core file {py} must not import {mod}",
                )

    def test_threads_and_affiliate_never_cross_import(self):
        threads_dir = PROJECT_ROOT / "pipelines" / "threads"
        affiliate_dir = PROJECT_ROOT / "pipelines" / "affiliate"
        for py in _iter_py_files(threads_dir):
            for mod in _imports_in_file(py):
                self.assertFalse(
                    mod.startswith("pipelines.affiliate"),
                    f"pipelines/threads file {py} must not import {mod}",
                )
        for py in _iter_py_files(affiliate_dir):
            for mod in _imports_in_file(py):
                self.assertFalse(
                    mod.startswith("pipelines.threads"),
                    f"pipelines/affiliate file {py} must not import {mod}",
                )


if __name__ == "__main__":
    unittest.main()
