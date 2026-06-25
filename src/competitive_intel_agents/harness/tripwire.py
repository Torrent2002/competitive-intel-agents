"""HallucinationTripwire — structural integrity check for artifact references.

Why a structural check at the harness level
-------------------------------------------
The reviewer already runs ``_verify_claim_support`` to ask an LLM
whether a claim is *semantically* supported by its sources. That check
catches "the source text doesn't really back this claim" hallucinations,
but it can't run until reviewer time, it costs tokens, and it only
checks claims — not reports.

Structural hallucinations are a different bug class: a claim cites
``source_id="src_acme_pricing_v2"``, but ``src_acme_pricing_v2`` was
never persisted to ``ArtifactStore`` (typo, race, an upstream rework
deleted it). ``AnalysisClaim.__post_init__`` already requires
``source_ids`` to be non-empty, but it cannot verify the ids actually
resolve — that needs the live store.

This tripwire closes that gap. It runs as a harness ``RoundHook`` so:

- it fires the moment an offending artifact is produced (no waiting for
  reviewer),
- it costs nothing (pure dict lookups, no LLM),
- it forces an ``abort`` decision, surfacing the failure clearly
  instead of letting downstream agents build on phantom references.

Failure mode taxonomy
---------------------
For every artifact id reported in ``result.output_artifact_ids`` this
round:

- ``AnalysisClaim`` — every ``source_id`` must resolve to a real
  ``SourceArtifact`` in the same run. Violations emit
  ``"tripwire:dangling_source:<sid>"``.
- ``ReportDraft`` — every ``claim_id`` must resolve to an
  ``AnalysisClaim`` (``"tripwire:dangling_claim:<cid>"``), and every
  ``source_id`` must resolve to a ``SourceArtifact``.
- ``SourceArtifact`` — leaf, nothing to verify.

Any violation sets ``force_decision="abort"``. The hook does not try
to "fix" anything; that's the rework loop's job.
"""

from __future__ import annotations

from competitive_intel_agents.artifacts import ArtifactNotFoundError, ArtifactStore
from competitive_intel_agents.harness.hooks import (
    BaseRoundHook,
    EMPTY_OUTCOME,
    HookOutcome,
    RoundHookContext,
)
from competitive_intel_agents.models import (
    AgentRoundResult,
    AnalysisClaim,
    ReportDraft,
    ToolCall,
    ToolResult,
)


class HallucinationTripwire(BaseRoundHook):
    """Force abort if any new artifact cites an id that doesn't resolve."""

    SOURCE_VIOLATION_PREFIX = "tripwire:dangling_source"
    CLAIM_VIOLATION_PREFIX = "tripwire:dangling_claim"

    def __init__(self, artifacts: ArtifactStore) -> None:
        self._artifacts = artifacts

    def after_round(
        self,
        ctx: RoundHookContext,
        result: AgentRoundResult,
        signed_tool_calls: list[ToolCall],
        tool_results: list[ToolResult],
    ) -> HookOutcome:
        violations: list[str] = []
        run_refs = self._run_references(ctx.run_id)
        for artifact_id in result.output_artifact_ids:
            artifact = self._safe_get(artifact_id)
            if artifact is None:
                # The agent reported an artifact id but it isn't in the
                # store yet. That's not a tripwire concern — could be
                # an in-flight write or an agent that staged the id
                # before committing. We only police *resolved*
                # references.
                continue
            if isinstance(artifact, AnalysisClaim):
                violations.extend(
                    self._dangling_sources(artifact.source_ids, run_refs)
                )
            elif isinstance(artifact, ReportDraft):
                violations.extend(
                    self._dangling_claims(artifact.claim_ids, run_refs)
                )
                violations.extend(
                    self._dangling_sources(artifact.source_ids, run_refs)
                )
            # SourceArtifact is a leaf — no further references to verify.

        if not violations:
            return EMPTY_OUTCOME
        return HookOutcome(
            extra_signals=tuple(violations),
            force_decision="abort",
        )

    def _run_references(self, run_id: str) -> tuple[set[str], set[str]]:
        """Return active source and claim id sets for one run.

        This avoids an N+1 pattern on SQLiteArtifactStore: a report with
        many references now pays one source query and one claim query,
        then O(1) membership checks, instead of one SELECT per id.
        """
        source_ids = {source.id for source in self._artifacts.list_sources(run_id)}
        claim_ids = {claim.id for claim in self._artifacts.list_claims(run_id)}
        return source_ids, claim_ids

    def _safe_get(self, artifact_id: str):
        try:
            return self._artifacts.get_artifact(artifact_id)
        except ArtifactNotFoundError:
            return None

    def _dangling_sources(
        self,
        source_ids: list[str],
        run_refs: tuple[set[str], set[str]],
    ) -> list[str]:
        live_source_ids, _ = run_refs
        violations: list[str] = []
        for sid in source_ids:
            if sid not in live_source_ids:
                violations.append(f"{self.SOURCE_VIOLATION_PREFIX}:{sid}")
        return violations

    def _dangling_claims(
        self,
        claim_ids: list[str],
        run_refs: tuple[set[str], set[str]],
    ) -> list[str]:
        _, live_claim_ids = run_refs
        violations: list[str] = []
        for cid in claim_ids:
            if cid not in live_claim_ids:
                violations.append(f"{self.CLAIM_VIOLATION_PREFIX}:{cid}")
        return violations


__all__ = ["HallucinationTripwire"]
