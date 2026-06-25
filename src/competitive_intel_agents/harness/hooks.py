"""Round-level hook protocol for harness reliability components.

The harness used to inline circuit breaking, stall detection and retry
bookkeeping into ``RuntimeHarness.run_round``. That worked, but it meant
adding a new policy required editing the core loop and the resulting
``_decide`` became opaque to anyone outside this package.

This module defines a small, explicit contract — ``RoundHook`` — that
each policy implements. The harness calls ``before_round`` once per
round before invoking the agent, then ``after_round`` once with the
agent's result and the executed tool I/O. Each hook returns a
``HookOutcome`` describing what signals to attach to the journal event
and whether to force a specific harness decision (e.g. ``"abort"`` for
a tripwire violation).

Hooks are intentionally small: they receive immutable context, observe
the round, and return data. They do not mutate the agent, the journal,
or the artifact store. State that a hook needs across rounds (e.g.
tool-signature counters) lives on the hook instance.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol, runtime_checkable

from competitive_intel_agents.models import (
    AgentName,
    AgentRoundResult,
    AgentState,
    HarnessDecision,
    ToolCall,
    ToolResult,
)


@dataclass(frozen=True)
class RoundHookContext:
    """Immutable per-round metadata passed to every hook call."""

    run_id: str
    agent: AgentName
    round: int
    is_final_round: bool


@dataclass(frozen=True)
class HookOutcome:
    """What a hook contributes back to the harness for this round.

    ``extra_signals`` are concatenated onto the round's signal list and
    surface in both the journal event and the harness ``_decide`` rule
    set. ``force_decision`` lets a hook short-circuit the decision
    machine — currently used by ``HallucinationTripwire`` to demand an
    immediate ``abort`` regardless of whether the agent reported the
    round as ``completed``.
    """

    extra_signals: tuple[str, ...] = ()
    force_decision: HarnessDecision | None = None


# Sentinel returned by hooks that have nothing to report — saves an
# allocation per round per no-op hook.
EMPTY_OUTCOME = HookOutcome()


@runtime_checkable
class RoundHook(Protocol):
    """Contract every reliability component implements.

    Implementors only need to override the methods they care about; the
    ``BaseRoundHook`` helper below provides no-op defaults so tests and
    user-defined hooks stay terse.
    """

    def before_round(self, ctx: RoundHookContext, state: AgentState) -> None:
        ...

    def after_round(
        self,
        ctx: RoundHookContext,
        result: AgentRoundResult,
        signed_tool_calls: list[ToolCall],
        tool_results: list[ToolResult],
    ) -> HookOutcome:
        ...


class BaseRoundHook:
    """Default no-op hook. Subclass and override only what you need."""

    def before_round(
        self, ctx: RoundHookContext, state: AgentState
    ) -> None:  # noqa: D401 - tiny protocol shim
        return None

    def after_round(
        self,
        ctx: RoundHookContext,
        result: AgentRoundResult,
        signed_tool_calls: list[ToolCall],
        tool_results: list[ToolResult],
    ) -> HookOutcome:
        return EMPTY_OUTCOME


@dataclass(frozen=True)
class HookChainOutcome:
    """Aggregate of every hook's HookOutcome for one round.

    The harness reduces ``HookOutcome`` instances from each hook in
    order into this struct so ``_decide`` has a single object to
    consult.
    """

    extra_signals: list[str] = field(default_factory=list)
    forced_decisions: list[HarnessDecision] = field(default_factory=list)

    @classmethod
    def collect(cls, outcomes: list[HookOutcome]) -> "HookChainOutcome":
        signals: list[str] = []
        forced: list[HarnessDecision] = []
        for outcome in outcomes:
            if outcome.extra_signals:
                signals.extend(outcome.extra_signals)
            if outcome.force_decision is not None:
                forced.append(outcome.force_decision)
        return cls(extra_signals=signals, forced_decisions=forced)


__all__ = [
    "BaseRoundHook",
    "EMPTY_OUTCOME",
    "HookChainOutcome",
    "HookOutcome",
    "RoundHook",
    "RoundHookContext",
]
