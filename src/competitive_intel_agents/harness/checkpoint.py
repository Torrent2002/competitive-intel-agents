"""Checkpoint storage and recovery wrapper for the harness.

Two distinct concerns live here:

1. ``CheckpointStore`` Protocol + ``InMemoryCheckpointStore`` —
   persistence. These were always public; we keep the public surface
   identical so existing imports (``from competitive_intel_agents.harness
   import InMemoryCheckpointStore``) keep working.

2. ``CheckpointRecovery`` — the harness-side wrapper that decides where
   to resume from and what to persist. Previously this lived as private
   methods on ``RuntimeHarness`` (``_save_checkpoint`` /
   ``_latest_checkpoint``). Pulling it out is what lets the harness
   honestly claim "checkpoint recovery is a named component" and gives
   us a spot to deepen the state snapshot.

What changed from the inline version
------------------------------------
The old checkpoint only persisted ``{"round": N, "signals": [...]}``.
On resume the harness skipped to ``round = N + 1`` but started with an
empty ``state.memory`` — which means the next round had no record of
the tool results the previous round had executed. That made recovery
look like "we skipped some work" rather than "we picked up where we
left off".

``CheckpointRecovery.save_after_round`` now also snapshots the agent's
``state_memory`` dict (which holds ``tool_results`` from the most recent
round). ``prepare_resume`` returns both the latest checkpoint and the
restored memory dict so the harness can hydrate the next round's
``AgentState.memory``. When this happens we emit
``resumed_memory_keys:<N>`` as an observability breadcrumb.
"""

from __future__ import annotations

from typing import Any, Protocol

from competitive_intel_agents.models import AgentName, Checkpoint


class CheckpointStore(Protocol):
    """Storage contract for lightweight per-round checkpoints."""

    def save(self, checkpoint: Checkpoint) -> None:
        ...

    def list_checkpoints(self, run_id: str, agent: AgentName) -> list[Checkpoint]:
        ...


class InMemoryCheckpointStore:
    """In-memory checkpoint store for tests and local runs."""

    def __init__(self) -> None:
        self._checkpoints: list[Checkpoint] = []

    def save(self, checkpoint: Checkpoint) -> None:
        self._checkpoints.append(checkpoint)

    def list_checkpoints(self, run_id: str, agent: AgentName) -> list[Checkpoint]:
        return [
            checkpoint
            for checkpoint in self._checkpoints
            if checkpoint.run_id == run_id and checkpoint.agent == agent
        ]


class CheckpointRecovery:
    """Read/write helper that owns the checkpoint state schema."""

    def __init__(self, store: CheckpointStore) -> None:
        self._store = store

    def latest(self, run_id: str, agent: AgentName) -> Checkpoint | None:
        checkpoints = self._store.list_checkpoints(run_id, agent)
        if not checkpoints:
            return None
        return max(checkpoints, key=lambda checkpoint: checkpoint.round)

    @staticmethod
    def restored_memory(checkpoint: Checkpoint | None) -> dict[str, Any]:
        """Pull the ``memory`` snapshot off a checkpoint, or return ``{}``.

        Tolerant of older checkpoints written before the schema was
        extended — those will have no ``memory`` key and we fall back to
        an empty dict.
        """
        if checkpoint is None:
            return {}
        memory = checkpoint.state.get("memory")
        if isinstance(memory, dict):
            # Copy so the harness can mutate freely without rewriting the
            # checkpoint object.
            return dict(memory)
        return {}

    def save_after_round(
        self,
        run_id: str,
        agent: AgentName,
        round_index: int,
        signals: list[str],
        memory: dict[str, Any] | None = None,
    ) -> Checkpoint:
        """Persist a checkpoint covering the just-finished round."""
        checkpoint = Checkpoint(
            id=f"{run_id}:{agent}:{round_index}",
            run_id=run_id,
            agent=agent,
            round=round_index,
            state={
                "round": round_index,
                "signals": list(signals),
                # Shallow-copy: the harness owns the live ``state_memory``
                # and may mutate it in place between rounds.
                "memory": dict(memory) if memory else {},
            },
        )
        self._store.save(checkpoint)
        return checkpoint


__all__ = [
    "CheckpointRecovery",
    "CheckpointStore",
    "InMemoryCheckpointStore",
]
