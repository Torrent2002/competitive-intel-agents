"""Direct unit tests for CircuitBreaker — the hook abstraction in isolation."""

from competitive_intel_agents.harness.circuit_breaker import CircuitBreaker
from competitive_intel_agents.harness.hooks import RoundHookContext
from competitive_intel_agents.models import AgentRoundResult, ToolCall


def _ctx(run_id: str = "run_a", agent: str = "collector", round_index: int = 1):
    return RoundHookContext(
        run_id=run_id, agent=agent, round=round_index, is_final_round=False
    )


def _call(signature: str = "sig_x", call_id: str = "call_1") -> ToolCall:
    return ToolCall(
        id=call_id, name="search", requested_by="collector", signature=signature
    )


def _empty_result() -> AgentRoundResult:
    return AgentRoundResult(completed=False)


def test_circuit_breaker_does_not_trip_under_limit() -> None:
    breaker = CircuitBreaker(repeated_tool_limit=3)

    # First call: count becomes 1, not yet at threshold.
    outcome = breaker.after_round(_ctx(), _empty_result(), [_call()], [])

    assert outcome.force_decision is None
    assert outcome.extra_signals == ()
    assert breaker.count_for("run_a", "collector", "search", "sig_x") == 1


def test_circuit_breaker_trips_on_third_repeat() -> None:
    breaker = CircuitBreaker(repeated_tool_limit=3)
    ctx = _ctx()

    breaker.after_round(ctx, _empty_result(), [_call()], [])
    breaker.after_round(ctx, _empty_result(), [_call()], [])
    outcome = breaker.after_round(ctx, _empty_result(), [_call()], [])

    assert outcome.force_decision == "abort"
    assert outcome.extra_signals == ("repeated_tool_call",)


def test_circuit_breaker_isolates_counts_across_runs() -> None:
    breaker = CircuitBreaker(repeated_tool_limit=2)

    breaker.after_round(_ctx(run_id="run_a"), _empty_result(), [_call()], [])
    breaker.after_round(_ctx(run_id="run_b"), _empty_result(), [_call()], [])

    # Each run only saw one call, so neither hit the limit yet.
    assert breaker.count_for("run_a", "collector", "search", "sig_x") == 1
    assert breaker.count_for("run_b", "collector", "search", "sig_x") == 1


def test_circuit_breaker_different_signatures_are_independent() -> None:
    breaker = CircuitBreaker(repeated_tool_limit=2)
    ctx = _ctx()

    breaker.after_round(ctx, _empty_result(), [_call(signature="sig_a")], [])
    outcome = breaker.after_round(
        ctx, _empty_result(), [_call(signature="sig_b")], []
    )

    assert outcome.force_decision is None
    assert breaker.count_for("run_a", "collector", "search", "sig_a") == 1
    assert breaker.count_for("run_a", "collector", "search", "sig_b") == 1


def test_circuit_breaker_rejects_invalid_limit() -> None:
    try:
        CircuitBreaker(repeated_tool_limit=0)
    except ValueError as error:
        assert "positive" in str(error)
    else:
        raise AssertionError("expected ValueError")
