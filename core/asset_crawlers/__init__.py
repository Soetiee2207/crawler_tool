"""Shared Next.js RSC stream parser and downloader helpers for asset crawlers."""

from __future__ import annotations

import json
import re
from typing import Iterator


_NEXT_F_RE = re.compile(r'self\.__next_f\.push\(\[\s*1\s*,\s*("(?:\\.|[^"\\])*")\s*\]\)')


def extract_next_f_stream(html: str) -> str:
    """Decode and concatenate all Next.js RSC `self.__next_f.push([1, ...])` string chunks."""
    parts: list[str] = []
    for m in _NEXT_F_RE.finditer(html):
        try:
            decoded = json.loads(m.group(1))
            if isinstance(decoded, str):
                parts.append(decoded)
        except json.JSONDecodeError:
            continue
    return "".join(parts)


def iter_json_objects(stream: str, anchor_token: str) -> Iterator[dict]:
    """Yield valid top-level JSON dict objects inside `stream` around `anchor_token`."""
    decoder = json.JSONDecoder()
    pos = 0
    seen: set[int] = set()
    while True:
        idx = stream.find(anchor_token, pos)
        if idx == -1:
            break
        start = stream.rfind("{", 0, idx + 1)
        pos = idx + len(anchor_token)
        if start == -1 or start in seen:
            continue
        # Walk backwards at most once if nested inside another brace
        try:
            obj, end = decoder.raw_decode(stream, start)
            if isinstance(obj, dict):
                seen.add(start)
                yield obj
                pos = max(pos, end)
        except json.JSONDecodeError:
            continue
