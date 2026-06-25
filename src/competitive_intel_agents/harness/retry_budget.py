"""RetryBudget — bounded retry counter for stall / tool-error rounds.

Why it's not a hook
-------------------
``CircuitBreaker`` and ``StallDetector`` are hooks because they observe
the round and emit signals. ``RetryBudget`` is *consulted* by
``RuntimeHarness._decide`` to translate a "should we retry?" question
into "do we still have budget for this reason on this agent?". It does
not emit signals on its own. Modeling it as a hook would force every
``after_round`` call to also know about the decision machine — leaky.

Why it's still its own class
----------------------------
The counter used to be ``RuntimeHarness._retry_counts`` and the helpers
``_retry_reason`` / ``_retry_exhausted`` / ``reset_retry_counts`` were
methods on the harness. Pulling it out:

- isolates the retry policy from the round loop,
- gives ``ReworkLoop`` a clean handle (``reset_retry_counts(agent)`` is
  called between rework attempts so each fresh attempt gets a full
  retry quota), and
- makes the keying explicit — retries are tracked per
  ``(run_id, agent, reason)`` so a stall and a tool error on the same
  agent each get their own budget.
"""

from __future__ import annotations

from competitive_intel_agents.models import AgentName


class RetryBudget:
    """Track and gate retries per ``(run_id, agent, reason)`` triple."""

    def __init__(self, max_retries: int = 2) -> None:
        if max_retries < 0:
            raise ValueError("max_retries must be non-negative")
        self._max_retries = max_retries
        self._counts: dict[tuple[str, AgentName, str], int] = {}

    def reason_for(self, has_error: bool, signals: list[str]) -> str:
        """Classify why a retry was requested. Stable strings; tests rely on these."""
        if has_error:
            return "error"
        if "stalled_round" in signals:
            return "stall"
        return "unknown"

    def consume(self, run_id: str, agent: AgentName, reason: str) -> bool:
        """Increment the counter for *(run_id, agent, reason)*; return True if exhausted.

        Mirrors the previous ``_retry_exhausted`` semantics: the very
        first call returns False (we've used 1 retry and ``max_retries``
        is the *additional* budget), and only when the count *exceeds*
        ``max_retries`` does it return True.
        """
        key = (run_id, agent, reason)
        self._counts[key] = self._counts.get(key, 0) + 1
        return self._counts[key] > self._max_retries

    def reset_for_agent(self, agent: AgentName) -> None:
        """Clear all counters for *agent*. Called between rework attempts."""
        keys_to_clear = [key for key in self._counts if key[1] == agent]
        for key in keys_to_clear:
            del self._counts[key]

    # Visible for tests/debugging.
    def count_for(self, run_id: str, agent: AgentName, reason: str) -> int:
        return self._counts.get((run_id, agent, reason), 0)


__all__ = ["RetryBudget"]
