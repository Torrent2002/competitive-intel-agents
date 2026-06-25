"""CircuitBreaker — round hook that fails fast on repeated identical tool calls.

Why this exists
---------------
An agent that loops on the same tool with the same args is the most
common failure mode in autonomous pipelines: the LLM picks an action,
the tool fails (or returns the same result), and the agent picks the
same action again. Without a circuit breaker the harness would happily
burn its round budget on identical calls and then ``abort`` at the
budget edge, losing the diagnostic signal that the *real* problem was a
loop.

This component used to live as ``RuntimeHarness._has_repeated_tool_call``
inline in the round loop. Pulling it out turns it into a named, testable
unit and clears the path for future strategies (per-tool thresholds,
sliding windows) without touching the harness core.

How it works
------------
Each tool call has a ``signature`` field that ``ToolRuntime`` fills in
deterministically (canonical-form hash of name + args). We keep a
``(run_id, agent, name, signature) -> count`` map across rounds. When
any signature hits ``repeated_tool_limit`` (default 3), this round
emits ``"repeated_tool_call"`` and demands ``abort``. The counter is
per-run so concurrent runs of the same agent stay isolated.
"""

from __future__ import annotations

from competitive_intel_agents.harness.hooks import (
    BaseRoundHook,
    EMPTY_OUTCOME,
    HookOutcome,
    RoundHookContext,
)
from competitive_intel_agents.models import (
    AgentName,
    AgentRoundResult,
    ToolCall,
    ToolResult,
)


class CircuitBreaker(BaseRoundHook):
    """Abort the round once any tool signature has fired ``limit`` times."""

    def __init__(self, repeated_tool_limit: int = 3) -> None:
        if repeated_tool_limit < 1:
            raise ValueError("repeated_tool_limit must be positive")
        self._limit = repeated_tool_limit
        # Key = (run_id, agent, tool_name, tool_signature). Keeping run_id
        # in the key isolates concurrent runs so one stuck run can't
        # poison another with the same signature.
        self._counts: dict[tuple[str, AgentName, str, str], int] = {}

    def after_round(
        self,
        ctx: RoundHookContext,
        result: AgentRoundResult,
        signed_tool_calls: list[ToolCall],
        tool_results: list[ToolResult],
    ) -> HookOutcome:
        tripped = False
        for call in signed_tool_calls:
            key = (ctx.run_id, ctx.agent, call.name, call.signature)
            self._counts[key] = self._counts.get(key, 0) + 1
            if self._counts[key] >= self._limit:
                tripped = True
        if tripped:
            return HookOutcome(
                extra_signals=("repeated_tool_call",),
                force_decision="abort",
            )
        return EMPTY_OUTCOME

    # Visible for tests / debugging — never called by the harness.
    def count_for(
        self, run_id: str, agent: AgentName, name: str, signature: str
    ) -> int:
        return self._counts.get((run_id, agent, name, signature), 0)


__all__ = ["CircuitBreaker"]
