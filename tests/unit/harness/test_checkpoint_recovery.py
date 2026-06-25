"""CheckpointRecovery tests — memory snapshot round-trip and harness wiring."""

from competitive_intel_agents.agents import BaseAgent
from competitive_intel_agents.harness import InMemoryCheckpointStore, RuntimeHarness
from competitive_intel_agents.harness.checkpoint import CheckpointRecovery
from competitive_intel_agents.journal import InMemoryJournalStore
from competitive_intel_agents.models import (
    AgentProfile,
    AgentRoundResult,
    AgentState,
    Checkpoint,
    CompetitiveIntelRequest,
    RunContext,
)
from competitive_intel_agents.runtime import ToolRuntime


def test_recovery_saves_memory_snapshot_into_checkpoint_state() -> None:
    store = InMemoryCheckpointStore()
    recovery = CheckpointRecovery(store)

    recovery.save_after_round(
        run_id="run_a",
        agent="collector",
        round_index=1,
        signals=["progress"],
        memory={"tool_results": [{"tool_call_id": "c1", "ok": True}]},
    )

    saved = store.list_checkpoints("run_a", "collector")
    assert len(saved) == 1
    state = saved[0].state
    assert state["round"] == 1
    assert state["signals"] == ["progress"]
    assert state["memory"]["tool_results"][0]["tool_call_id"] == "c1"


def test_restored_memory_handles_legacy_checkpoint_without_memory_key() -> None:
    # Pre-extension checkpoints only had {round, signals}. Recovery
    # must tolerate them and return an empty dict.
    legacy = Checkpoint(
        id="run_a:collector:1",
        run_id="run_a",
        agent="collector",
        round=1,
        state={"round": 1, "signals": ["x"]},
    )
    assert CheckpointRecovery.restored_memory(legacy) == {}
    assert CheckpointRecovery.restored_memory(None) == {}


def test_restored_memory_returns_shallow_copy_of_top_level() -> None:
    """``restored_memory`` shallow-copies the top-level dict.

    The harness only ever wholesale-replaces ``state_memory["tool_results"]``
    each round, so a shallow copy is enough to prevent the restored
    state from accidentally mutating the stored checkpoint's key set.
    Deep copy would be wasteful here.
    """
    ckpt = Checkpoint(
        id="x", run_id="r", agent="collector", round=1,
        state={"round": 1, "signals": [], "memory": {"k": "value"}},
    )
    restored = CheckpointRecovery.restored_memory(ckpt)
    restored["new_key"] = "extra"
    # Adding a top-level key in the restored dict must not pollute
    # the stored checkpoint's memory dict.
    assert "new_key" not in ckpt.state["memory"]


class RememberMemoryAgent(BaseAgent):
    """Agent that records whatever state.memory it sees on each round."""

    name = "collector"

    def __init__(self) -> None:
        self.seen_memories: list[dict] = []

    def run_round(self, context: RunContext, state: AgentState) -> AgentRoundResult:
        self.seen_memories.append(dict(state.memory))
        return AgentRoundResult(completed=True, signals=["resumed"])


def test_runtime_harness_resume_hydrates_memory_into_next_round() -> None:
    journal = InMemoryJournalStore()
    checkpoints = InMemoryCheckpointStore()
    # Simulate a prior run that finished round 2 with one tool_result
    # in memory.
    checkpoints.save(
        Checkpoint(
            id="run_a:collector:2",
            run_id="run_a",
            agent="collector",
            round=2,
            state={
                "round": 2,
                "signals": ["progress"],
                "memory": {
                    "tool_results": [
                        {"tool_call_id": "prev_call", "ok": True}
                    ]
                },
            },
        )
    )
    agent = RememberMemoryAgent()
    harness = RuntimeHarness(journal, ToolRuntime(), checkpoints)

    context = RunContext(
        run_id="run_a",
        request=CompetitiveIntelRequest(company="ACME"),
        agent_profiles={
            "collector": AgentProfile(
                agent="collector", max_rounds=5, allowed_tools=[]
            )
        },
    )
    harness.run_agent(context, agent)

    # The resumed round (round 3) saw the restored tool_results in
    # state.memory — proving the snapshot actually flowed through.
    assert len(agent.seen_memories) == 1
    assert agent.seen_memories[0]["tool_results"][0]["tool_call_id"] == "prev_call"

    event = journal.list_run_events("run_a")[0]
    assert "resumed_from_checkpoint:run_a:collector:2" in event.signals
    assert any(s.startswith("resumed_memory_keys:") for s in event.signals)
