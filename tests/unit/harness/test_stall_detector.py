"""Direct unit tests for StallDetector."""

from competitive_intel_agents.harness.hooks import RoundHookContext
from competitive_intel_agents.harness.stall_detector import StallDetector
from competitive_intel_agents.models import AgentRoundResult, ToolCall


def _ctx():
    return RoundHookContext(
        run_id="run_a", agent="collector", round=1, is_final_round=False
    )


def test_stall_detector_flags_empty_unfinished_round() -> None:
    detector = StallDetector()
    result = AgentRoundResult(completed=False)

    outcome = detector.after_round(_ctx(), result, [], [])

    assert outcome.extra_signals == ("stalled_round",)
    # Stall doesn't force a decision — RetryBudget+_decide owns that.
    assert outcome.force_decision is None


def test_stall_detector_ignores_completed_round() -> None:
    detector = StallDetector()
    result = AgentRoundResult(completed=True)

    outcome = detector.after_round(_ctx(), result, [], [])

    assert outcome.extra_signals == ()


def test_stall_detector_ignores_round_with_tool_calls() -> None:
    detector = StallDetector()
    result = AgentRoundResult(
        completed=False,
        tool_calls=[ToolCall(id="c1", name="search", requested_by="collector")],
    )

    outcome = detector.after_round(
        _ctx(), result, list(result.tool_calls), []
    )

    assert outcome.extra_signals == ()


def test_stall_detector_ignores_round_with_artifact_progress() -> None:
    detector = StallDetector()
    result = AgentRoundResult(completed=False, output_artifact_ids=["src_1"])

    outcome = detector.after_round(_ctx(), result, [], [])

    assert outcome.extra_signals == ()


def test_stall_detector_ignores_rework_required() -> None:
    detector = StallDetector()
    result = AgentRoundResult(completed=False, signals=["rework_required"])

    outcome = detector.after_round(_ctx(), result, [], [])

    # Rework is a controlled exit, not a stall.
    assert outcome.extra_signals == ()
