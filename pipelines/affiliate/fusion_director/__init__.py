"""Affiliate AI Fusion Director & risky claims checker."""

from .claim_checker import RiskyClaimHit, check_risky_claims
from .director import (
    AffiliateAiPlan,
    AffiliateExtraText,
    AffiliateSceneDraft,
    AffiliateScriptDraft,
    AffiliateSubtitleStyle,
    generate_fusion_draft,
    load_draft,
    save_draft,
    summarize_draft,
)

__all__ = [
    "AffiliateAiPlan",
    "AffiliateExtraText",
    "AffiliateSceneDraft",
    "AffiliateScriptDraft",
    "AffiliateSubtitleStyle",
    "RiskyClaimHit",
    "check_risky_claims",
    "generate_fusion_draft",
    "load_draft",
    "save_draft",
    "summarize_draft",
]
