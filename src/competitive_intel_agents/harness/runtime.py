"""Runtime harness for observable, budgeted agent execution.

This file is the round loop. All the reliability *policies* live in
sibling modules and plug in via the ``RoundHook`` protocol:

- ``circuit_breaker.CircuitBreaker`` — repeated identical tool calls
- ``stall_detector.StallDetector`` — empty / read-only rounds
- ``tripwire.HallucinationTripwire`` — dangling artifact references
- ``checkpoint.CheckpointRecovery`` — round-level resume
- ``retry_budget.RetryBudget`` — bounded retry counter

``RuntimeHarness`` just sequences agent rounds, calls each hook's
``before_round`` and ``after_round``, collects their ``HookOutcome``s,
hands the merged signal list to ``_decide``, and journals the result.
"""

from __future__ import annotations

from dataclasses import replace
from typing import Any

from competitive_intel_agents.agents import Agent
from competitive_intel_agents.artifacts import ArtifactStore
from competitive_intel_agents.harness.checkpoint import (
    CheckpointRecovery,
    CheckpointStore,
    InMemoryCheckpointStore,
)
from competitive_intel_agents.harness.circuit_breaker import CircuitBreaker
from competitive_intel_agents.harness.hooks import (
    HookChainOutcome,
    HookOutcome,
    RoundHook,
    RoundHookContext,
)
from competitive_intel_agents.harness.retry_budget import RetryBudget
from competitive_intel_agents.harness.stall_detector import StallDetector
from competitive_intel_agents.harness.tripwire import HallucinationTripwire
from competitive_intel_agents.journal import JournalStore
from competitive_intel_agents.models import (
    AgentName,
    AgentResult,
    AgentRoundResult,
    AgentState,
    Checkpoint,
    HarnessDecision,
    RoundEvent,
    RunContext,
    ToolCall,
    ToolResult,
)
from competitive_intel_agents.runtime import ToolRuntime


class RuntimeHarness:
    """Wrap agent rounds with budget, tool execution, journaling, and hook chain."""

    def __init__(
        self,
        journal: JournalStore,
        tool_runtime: ToolRuntime,
        checkpoints: CheckpointStore | None = None,
        repeated_tool_limit: int = 3,
        max_retries: int = 2,
        artifacts: ArtifactStore | None = None,
        extra_hooks: list[RoundHook] | None = None,
    ) -> None:
        self._journal = journal
        self._tool_runtime = tool_runtime
        self._recovery = CheckpointRecovery(checkpoints) if checkpoints else None
        self._retry_budget = RetryBudget(max_retries)
        # Public-ish on the instance for tests/diagnostics, but treated
        # as implementation detail by orchestration code — touch via the
        # hook chain.
        self._circuit_breaker = CircuitBreaker(repeated_tool_limit)
        self._stall_detector = StallDetector()
        self._tripwire = (
            HallucinationTripwire(artifacts) if artifacts is not None else None
        )

        builtin_hooks: list[RoundHook] = [
            self._circuit_breaker,
            self._stall_detector,
        ]
        if self._tripwire is not None:
            builtin_hooks.append(self._tripwire)
        self._hooks: list[RoundHook] = builtin_hooks + list(extra_hooks or [])

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def run_agent(self, context: RunContext, agent: Agent) -> AgentResult:
        max_rounds = self._max_rounds(context, agent.name)
        output_artifact_ids: list[str] = []
        review_feedback = []
        last_decision: HarnessDecision = "abort"
        state_memory: dict[str, Any] = {}

        latest_checkpoint = (
            self._recovery.latest(context.run_id, agent.name)
            if self._recovery is not None
            else None
        )
        start_round = latest_checkpoint.round + 1 if latest_checkpoint else 1
        if latest_checkpoint is not None:
            state_memory.update(CheckpointRecovery.restored_memory(latest_checkpoint))

        for round_index in range(start_round, max_rounds + 1):
            event = self.run_round(
                context,
                agent,
                round_index=round_index,
                is_budget_final_round=round_index == max_rounds,
                state_memory=state_memory,
                last_checkpoint_id=(
                    latest_checkpoint.id if latest_checkpoint else None
                ),
            )
            latest_checkpoint = None
            output_artifact_ids.extend(event.output_artifact_ids)
            review_feedback.extend(event.review_feedback)
            last_decision = event.decision
            if event.decision in {"stop", "rework", "abort"}:
                return AgentResult(
                    agent=agent.name,
                    decision=event.decision,
                    rounds=round_index,
                    output_artifact_ids=output_artifact_ids,
                    review_feedback=review_feedback,
                )

        return AgentResult(
            agent=agent.name,
            decision=last_decision,
            rounds=max_rounds,
            output_artifact_ids=output_artifact_ids,
            review_feedback=review_feedback,
        )

    def run_round(
        self,
        context: RunContext,
        agent: Agent,
        round_index: int,
        is_budget_final_round: bool = False,
        state_memory: dict[str, Any] | None = None,
        last_checkpoint_id: str | None = None,
    ) -> RoundEvent:
        state = AgentState(
            agent=agent.name,
            round=round_index,
            memory=dict(state_memory or {}),
            last_checkpoint_id=last_checkpoint_id,
        )

        ctx = RoundHookContext(
            run_id=context.run_id,
            agent=agent.name,
            round=round_index,
            is_final_round=is_budget_final_round,
        )
        for hook in self._hooks:
            hook.before_round(ctx, state)

        result = agent.run_round(context, state)
        signed_tool_calls, tool_results, tool_error_signals = self._execute_tool_calls(
            context,
            agent.name,
            result.tool_calls,
        )

        if state_memory is not None:
            state_memory["tool_results"] = [
                tool_result.to_dict() for tool_result in tool_results
            ]

        hook_outcomes: list[HookOutcome] = []
        for hook in self._hooks:
            hook_outcomes.append(
                hook.after_round(ctx, result, signed_tool_calls, tool_results)
            )
        hook_chain = HookChainOutcome.collect(hook_outcomes)

        signals: list[str] = [
            *result.signals,
            *tool_error_signals,
            *hook_chain.extra_signals,
        ]
        if last_checkpoint_id:
            signals.append(f"resumed_from_checkpoint:{last_checkpoint_id}")
            restored_keys = len(state.memory)
            if restored_keys:
                signals.append(f"resumed_memory_keys:{restored_keys}")

        decision = self._decide(
            completed=result.completed,
            has_error=bool(result.error or tool_error_signals),
            made_progress=bool(result.output_artifact_ids),
            run_id=context.run_id,
            agent=agent.name,
            signals=signals,
            is_budget_final_round=is_budget_final_round,
            forced_decisions=hook_chain.forced_decisions,
        )

        event = RoundEvent(
            id=f"{context.run_id}:{agent.name}:{round_index}",
            run_id=context.run_id,
            agent=agent.name,
            round=round_index,
            decision=decision,
            tool_calls=signed_tool_calls,
            tool_results=tool_results,
            output_artifact_ids=result.output_artifact_ids,
            signals=signals,
            review_feedback=result.review_feedback,
        )
        self._journal.append(event)
        self._save_checkpoint(
            context, agent.name, round_index, result.signals, state_memory or {}
        )
        return event

    def reset_retry_counts(self, agent: AgentName) -> None:
        """Clear retry counts for *agent* (called between rework attempts)."""
        self._retry_budget.reset_for_agent(agent)

    # ------------------------------------------------------------------
    # Internals
    # ------------------------------------------------------------------

    def _execute_tool_calls(
        self,
        context: RunContext,
        agent: AgentName,
        tool_calls: list[ToolCall],
    ) -> tuple[list[ToolCall], list[ToolResult], list[str]]:
        signed_tool_calls: list[ToolCall] = []
        tool_results: list[ToolResult] = []
        tool_error_signals: list[str] = []
        for call in tool_calls:
            signature = self._tool_runtime.signature(call)
            signed_call = replace(call, signature=signature)
            signed_tool_calls.append(signed_call)
            result = self._tool_runtime.execute(agent, signed_call, context=context)
            tool_results.append(result)
            if not result.ok:
                tool_error_signals.append(f"tool_error:{call.id}")
        return signed_tool_calls, tool_results, tool_error_signals

    def _decide(
        self,
        completed: bool,
        has_error: bool,
        made_progress: bool,
        run_id: str,
        agent: AgentName,
        signals: list[str],
        is_budget_final_round: bool,
        forced_decisions: list[HarnessDecision],
    ) -> HarnessDecision:
        # 1. Hook-forced decisions win. Abort beats rework — a tripwire
        #    that demands abort must not be overridden by a coexisting
        #    rework hint.
        if "abort" in forced_decisions:
            return "abort"
        if "rework" in forced_decisions:
            return "rework"

        # 2. Original decision machine (unchanged semantics).
        if completed:
            return "stop"
        if "rework_required" in signals:
            return "rework"
        if "non_retryable_error" in signals:
            return "abort"
        if "repeated_tool_call" in signals:
            # Circuit breaker also returns force_decision="abort", so
            # this branch is defensive: any path that injects the
            # signal without forcing still triggers abort.
            return "abort"
        if has_error and made_progress and not is_budget_final_round:
            signals.append("partial_tool_error_tolerated")
            return "continue"
        if (
            has_error
            and "alternate_fetch_after_error" in signals
            and not is_budget_final_round
        ):
            signals.append("alternate_tool_error_tolerated")
            return "continue"
        if has_error or "stalled_round" in signals:
            reason = self._retry_budget.reason_for(has_error, signals)
            if self._retry_budget.consume(run_id, agent, reason):
                signals.append("max_errors_tolerated")
                return "stop"
            return "retry"
        if is_budget_final_round:
            return "abort"
        return "continue"

    def _save_checkpoint(
        self,
        context: RunContext,
        agent: AgentName,
        round_index: int,
        signals: list[str],
        memory: dict[str, Any],
    ) -> Checkpoint | None:
        if self._recovery is None:
            return None
        return self._recovery.save_after_round(
            run_id=context.run_id,
            agent=agent,
            round_index=round_index,
            signals=signals,
            memory=memory,
        )

    @staticmethod
    def _max_rounds(context: RunContext, agent: AgentName) -> int:
        profile = context.agent_profiles.get(agent)
        if profile is None:
            return 1
        return profile.max_rounds


__all__ = [
    "CheckpointStore",
    "InMemoryCheckpointStore",
    "RuntimeHarness",
]
