"""Affiliate AI Fusion Director & risky claims checker."""

from .claim_checker import RiskyClaimHit, check_risky_claims
from .director import (
    AffiliateAiPlan,
    AffiliateSceneDraft,
    AffiliateScriptDraft,
    generate_fusion_draft,
    load_draft,
    save_draft,
    summarize_draft,
)

__all__ = [
    "AffiliateAiPlan",
    "AffiliateSceneDraft",
    "AffiliateScriptDraft",
    "RiskyClaimHit",
    "check_risky_claims",
    "generate_fusion_draft",
    "load_draft",
    "save_draft",
    "summarize_draft",
]
