"""Scanner flagging risky TikTok Shop claims in Affiliate script scenes."""

from __future__ import annotations

import json
import re
from pathlib import Path

from pydantic import BaseModel

RISK_RULES_PATH = Path(__file__).resolve().parent / "risky_claims.json"


class RiskyClaimHit(BaseModel):
    scene_index: int
    scene_id: str
    field: str
    matched_phrase: str
    category: str
    severity: str
    suggestion: str


def load_rules(path: Path = RISK_RULES_PATH) -> list[dict]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return list(data.get("rules", []))


def check_risky_claims(scenes: list[dict], rules_path: Path = RISK_RULES_PATH) -> list[RiskyClaimHit]:
    rules = load_rules(rules_path)
    hits: list[RiskyClaimHit] = []
    for idx, sc in enumerate(scenes, start=1):
        sid = str(sc.get("id") or f"sc_{idx}")
        for field_name in ("display_text", "tts_text", "read_text"):
            text = str(sc.get(field_name) or "")
            if not text:
                continue
            for rule in rules:
                for pat in rule.get("patterns", []):
                    if m := re.search(re.escape(pat), text, flags=re.IGNORECASE):
                        hits.append(
                            RiskyClaimHit(
                                scene_index=idx,
                                scene_id=sid,
                                field=field_name,
                                matched_phrase=m.group(0),
                                category=str(rule.get("category") or "general"),
                                severity=str(rule.get("severity") or "medium"),
                                suggestion=str(rule.get("suggestion") or ""),
                            )
                        )
    return hits
