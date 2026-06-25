"""End-to-end + unit tests for HallucinationTripwire.

Covers:
- Direct hook unit tests (claim with dangling source_id, report with
  dangling claim_id, all references resolve, no-artifacts no-op).
- Harness integration via ``RuntimeHarness(artifacts=...)`` to confirm
  the hook is wired by default and forces the round decision to
  ``abort`` over an agent-reported ``completed=True``.
"""

from competitive_intel_agents.agents import BaseAgent
from competitive_intel_agents.artifacts import InMemoryArtifactStore
from competitive_intel_agents.harness import RuntimeHarness
from competitive_intel_agents.harness.hooks import RoundHookContext
from competitive_intel_agents.harness.tripwire import HallucinationTripwire
from competitive_intel_agents.journal import InMemoryJournalStore
from competitive_intel_agents.models import (
    AgentProfile,
    AgentRoundResult,
    AgentState,
    AnalysisClaim,
    CompetitiveIntelRequest,
    ReportDraft,
    RunContext,
    SourceArtifact,
)
from competitive_intel_agents.runtime import ToolRuntime


# ---------------------------------------------------------------------------
# Unit tests against the hook in isolation
# ---------------------------------------------------------------------------


def _ctx(run_id: str = "run_a"):
    return RoundHookContext(
        run_id=run_id, agent="analyst", round=1, is_final_round=False
    )


def _result(*artifact_ids: str) -> AgentRoundResult:
    return AgentRoundResult(completed=True, output_artifact_ids=list(artifact_ids))


def test_tripwire_clean_run_passes() -> None:
    store = InMemoryArtifactStore()
    store.save_source(SourceArtifact(id="src_1", run_id="run_a", url="https://x"))
    store.save_claim(
        AnalysisClaim(
            id="cl_1", run_id="run_a", text="ACME priced at $9", source_ids=["src_1"]
        )
    )
    tripwire = HallucinationTripwire(store)

    outcome = tripwire.after_round(_ctx(), _result("cl_1"), [], [])

    assert outcome.extra_signals == ()
    assert outcome.force_decision is None


def test_tripwire_catches_dangling_source_in_claim() -> None:
    store = InMemoryArtifactStore()
    # Note: no SourceArtifact saved for src_ghost.
    store.save_source(SourceArtifact(id="src_real", run_id="run_a", url="https://x"))
    store.save_claim(
        AnalysisClaim(
            id="cl_bad",
            run_id="run_a",
            text="hallucinated",
            source_ids=["src_real", "src_ghost"],
        )
    )
    tripwire = HallucinationTripwire(store)

    outcome = tripwire.after_round(_ctx(), _result("cl_bad"), [], [])

    assert outcome.force_decision == "abort"
    assert "tripwire:dangling_source:src_ghost" in outcome.extra_signals
    # Real source must not be flagged.
    assert "tripwire:dangling_source:src_real" not in outcome.extra_signals


def test_tripwire_catches_dangling_claim_in_report() -> None:
    store = InMemoryArtifactStore()
    store.save_source(SourceArtifact(id="src_1", run_id="run_a", url="https://x"))
    store.save_claim(
        AnalysisClaim(
            id="cl_real", run_id="run_a", text="real", source_ids=["src_1"]
        )
    )
    store.save_report(
        ReportDraft(
            id="rpt_1",
            run_id="run_a",
            sections={"summary": "..."},
            claim_ids=["cl_real", "cl_phantom"],
            source_ids=["src_1"],
        )
    )
    tripwire = HallucinationTripwire(store)

    outcome = tripwire.after_round(_ctx(), _result("rpt_1"), [], [])

    assert outcome.force_decision == "abort"
    assert "tripwire:dangling_claim:cl_phantom" in outcome.extra_signals


def test_tripwire_ignores_unresolved_artifact_ids() -> None:
    """If the agent reports an id we can't find in the store yet, skip it.

    The hook only polices *resolved* references; an unstaged id is the
    agent's problem, not a hallucination problem.
    """
    store = InMemoryArtifactStore()
    tripwire = HallucinationTripwire(store)

    outcome = tripwire.after_round(_ctx(), _result("uncommitted_id"), [], [])

    assert outcome.extra_signals == ()
    assert outcome.force_decision is None


def test_tripwire_uses_run_reference_sets_for_link_validation() -> None:
    """Reference validation should not issue one get_artifact per linked id."""

    class CountingStore(InMemoryArtifactStore):
        def __init__(self) -> None:
            super().__init__()
            self.get_calls: list[str] = []

        def get_artifact(self, artifact_id: str):
            self.get_calls.append(artifact_id)
            return super().get_artifact(artifact_id)

    store = CountingStore()
    for index in range(3):
        store.save_source(
            SourceArtifact(
                id=f"src_{index}", run_id="run_a", url=f"https://x/{index}"
            )
        )
    store.save_claim(
        AnalysisClaim(
            id="cl_1",
            run_id="run_a",
            text="real",
            source_ids=["src_0"],
        )
    )
    store.save_report(
        ReportDraft(
            id="rpt_1",
            run_id="run_a",
            sections={"summary": "..."},
            claim_ids=["cl_1", "cl_ghost"],
            source_ids=["src_0", "src_1", "src_2", "src_ghost"],
        )
    )
    tripwire = HallucinationTripwire(store)

    outcome = tripwire.after_round(_ctx(), _result("rpt_1"), [], [])

    # Only the output artifact itself needs get_artifact. Linked ids are
    # checked through run-scoped source/claim sets, avoiding N+1 lookups.
    assert store.get_calls == ["rpt_1"]
    assert outcome.force_decision == "abort"
    assert "tripwire:dangling_claim:cl_ghost" in outcome.extra_signals
    assert "tripwire:dangling_source:src_ghost" in outcome.extra_signals


# ---------------------------------------------------------------------------
# Integration: tripwire wired into RuntimeHarness
# ---------------------------------------------------------------------------


class CommitDanglingClaimAgent(BaseAgent):
    name = "analyst"

    def __init__(self, store: InMemoryArtifactStore) -> None:
        self._store = store

    def run_round(self, context: RunContext, state: AgentState) -> AgentRoundResult:
        # Save a claim that references a source id that was never saved.
        claim = AnalysisClaim(
            id="cl_bad",
            run_id=context.run_id,
            text="ACME spent $42M",
            source_ids=["src_ghost"],
        )
        self._store.save_claim(claim)
        return AgentRoundResult(completed=True, output_artifact_ids=[claim.id])


def test_runtime_harness_tripwire_overrides_completed_to_abort() -> None:
    journal = InMemoryJournalStore()
    artifacts = InMemoryArtifactStore()
    harness = RuntimeHarness(journal, ToolRuntime(), artifacts=artifacts)

    context = RunContext(
        run_id="run_a",
        request=CompetitiveIntelRequest(company="ACME"),
        agent_profiles={
            "analyst": AgentProfile(agent="analyst", max_rounds=1, allowed_tools=[])
        },
    )

    result = harness.run_agent(context, CommitDanglingClaimAgent(artifacts))
    events = journal.list_run_events("run_a")

    # Agent reported completed=True, but tripwire forces abort.
    assert result.decision == "abort"
    assert events[0].decision == "abort"
    assert "tripwire:dangling_source:src_ghost" in events[0].signals


def test_runtime_harness_without_artifacts_disables_tripwire() -> None:
    """Backward-compat: existing test fixtures pass no ArtifactStore."""
    harness = RuntimeHarness(InMemoryJournalStore(), ToolRuntime())

    # Trip-wire field is None on the harness instance.
    assert harness._tripwire is None  # noqa: SLF001 — explicit white-box check
