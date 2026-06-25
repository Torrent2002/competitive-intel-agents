"""Tests for the RoundHook protocol + custom hook injection into RuntimeHarness."""

from competitive_intel_agents.agents import BaseAgent
from competitive_intel_agents.harness import RuntimeHarness
from competitive_intel_agents.harness.hooks import (
    BaseRoundHook,
    HookChainOutcome,
    HookOutcome,
    RoundHookContext,
)
from competitive_intel_agents.journal import InMemoryJournalStore
from competitive_intel_agents.models import (
    AgentProfile,
    AgentRoundResult,
    AgentState,
    CompetitiveIntelRequest,
    RunContext,
    ToolCall,
    ToolResult,
)
from competitive_intel_agents.runtime import ToolRuntime


def test_hook_chain_outcome_aggregates_signals_in_order() -> None:
    chain = HookChainOutcome.collect(
        [
            HookOutcome(extra_signals=("a", "b")),
            HookOutcome(),
            HookOutcome(extra_signals=("c",), force_decision="rework"),
            HookOutcome(force_decision="abort"),
        ]
    )
    assert chain.extra_signals == ["a", "b", "c"]
    # forced_decisions list preserves order; the harness chooses the
    # winner separately (abort > rework).
    assert chain.forced_decisions == ["rework", "abort"]


class RecordingHook(BaseRoundHook):
    def __init__(self) -> None:
        self.before_seen: list[int] = []
        self.after_seen: list[int] = []

    def before_round(self, ctx: RoundHookContext, state: AgentState) -> None:
        self.before_seen.append(ctx.round)

    def after_round(
        self,
        ctx: RoundHookContext,
        result: AgentRoundResult,
        signed_tool_calls: list[ToolCall],
        tool_results: list[ToolResult],
    ) -> HookOutcome:
        self.after_seen.append(ctx.round)
        return HookOutcome(extra_signals=(f"recorder:r{ctx.round}",))


class CompletingAgent(BaseAgent):
    name = "collector"

    def run_round(self, context: RunContext, state: AgentState) -> AgentRoundResult:
        return AgentRoundResult(completed=True)


def _context(max_rounds: int = 1) -> RunContext:
    return RunContext(
        run_id="run_a",
        request=CompetitiveIntelRequest(company="ACME"),
        agent_profiles={
            "collector": AgentProfile(
                agent="collector", max_rounds=max_rounds, allowed_tools=[]
            )
        },
    )


def test_extra_hook_runs_before_and_after_round() -> None:
    journal = InMemoryJournalStore()
    recorder = RecordingHook()
    harness = RuntimeHarness(journal, ToolRuntime(), extra_hooks=[recorder])

    harness.run_agent(_context(), CompletingAgent())

    assert recorder.before_seen == [1]
    assert recorder.after_seen == [1]
    event = journal.list_run_events("run_a")[0]
    assert "recorder:r1" in event.signals


class AbortingHook(BaseRoundHook):
    def after_round(
        self,
        ctx: RoundHookContext,
        result: AgentRoundResult,
        signed_tool_calls: list[ToolCall],
        tool_results: list[ToolResult],
    ) -> HookOutcome:
        return HookOutcome(
            extra_signals=("custom_tripwire",), force_decision="abort"
        )


def test_hook_force_decision_overrides_completed_stop() -> None:
    journal = InMemoryJournalStore()
    harness = RuntimeHarness(journal, ToolRuntime(), extra_hooks=[AbortingHook()])

    result = harness.run_agent(_context(), CompletingAgent())
    event = journal.list_run_events("run_a")[0]

    # Agent reported completed=True (would normally be "stop"); hook's
    # forced "abort" wins via the new priority rule in _decide.
    assert result.decision == "abort"
    assert event.decision == "abort"
    assert "custom_tripwire" in event.signals
