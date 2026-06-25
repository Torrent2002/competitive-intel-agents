"""StallDetector — round hook that flags rounds making zero observable progress.

An agent is *stalled* when:

- it did not signal ``completed`` (still claims more to do), AND
- it produced no tool calls (didn't try to gather more info), AND
- it produced no output artifacts (didn't commit anything), AND
- it did not explicitly request rework (``rework_required`` is a
  controlled exit, not a stall).

That's a read-only round — pure dead air. Without a detector the agent
would happily eat its remaining round budget producing nothing.

This component used to be ``RuntimeHarness._is_stalled`` inline. We
keep the predicate identical so the existing test
``test_stalled_read_only_rounds_emit_stall_signal_and_abort_after_retries``
passes unchanged. The difference is that emitting the signal is now a
hook concern; the *response* to the signal (retry, then abort once the
retry budget is gone) still lives in ``RuntimeHarness._decide`` via
``RetryBudget``, because that decision depends on round-budget state
the hook doesn't see.
"""

from __future__ import annotations

from competitive_intel_agents.harness.hooks import (
    BaseRoundHook,
    EMPTY_OUTCOME,
    HookOutcome,
    RoundHookContext,
)
from competitive_intel_agents.models import (
    AgentRoundResult,
    ToolCall,
    ToolResult,
)


class StallDetector(BaseRoundHook):
    """Emit ``stalled_round`` when an agent produces nothing actionable."""

    STALL_SIGNAL = "stalled_round"

    def after_round(
        self,
        ctx: RoundHookContext,
        result: AgentRoundResult,
        signed_tool_calls: list[ToolCall],
        tool_results: list[ToolResult],
    ) -> HookOutcome:
        if self._is_stalled(result):
            return HookOutcome(extra_signals=(self.STALL_SIGNAL,))
        return EMPTY_OUTCOME

    @staticmethod
    def _is_stalled(result: AgentRoundResult) -> bool:
        return (
            not result.completed
            and not result.tool_calls
            and not result.output_artifact_ids
            and "rework_required" not in result.signals
        )


__all__ = ["StallDetector"]
