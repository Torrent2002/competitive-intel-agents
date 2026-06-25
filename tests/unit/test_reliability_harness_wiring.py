"""Regression tests for the CR fixes on Reliability Harness wiring.

These tests intentionally inspect wiring rather than running networked
real-web flows. The bugs fixed here were construction-time mistakes:
custom real-web harnesses were passed into Orchestrator without the
ArtifactStore, silently disabling HallucinationTripwire.
"""

from pathlib import Path
from tempfile import TemporaryDirectory

from competitive_intel_agents.cli import _make_orchestrator
from competitive_intel_agents.harness.tripwire import HallucinationTripwire
from competitive_intel_agents.web import _make_web_orchestrator
from competitive_intel_agents.workspace import LocalWorkspace


CONFIG = Path("config/agent_profiles.yaml")


def test_cli_real_web_harness_enables_tripwire_with_workspace() -> None:
    with TemporaryDirectory() as tmpdir:
        workspace = LocalWorkspace(tmpdir)

        orchestrator = _make_orchestrator(CONFIG, workspace, real_web=True)

        tripwire = getattr(orchestrator._harness, "_tripwire")  # noqa: SLF001
        assert isinstance(tripwire, HallucinationTripwire)
        assert tripwire._artifacts is workspace.artifacts  # noqa: SLF001


def test_cli_real_web_harness_enables_tripwire_without_workspace() -> None:
    orchestrator = _make_orchestrator(CONFIG, None, real_web=True)

    tripwire = getattr(orchestrator._harness, "_tripwire")  # noqa: SLF001
    assert isinstance(tripwire, HallucinationTripwire)
    assert tripwire._artifacts is orchestrator.artifacts  # noqa: SLF001


def test_web_real_web_harness_enables_tripwire() -> None:
    with TemporaryDirectory() as tmpdir:
        workspace = LocalWorkspace(tmpdir)

        orchestrator = _make_web_orchestrator(
            workspace, real_web=True, real_model=False
        )

        tripwire = getattr(orchestrator._harness, "_tripwire")  # noqa: SLF001
        assert isinstance(tripwire, HallucinationTripwire)
        assert tripwire._artifacts is workspace.artifacts  # noqa: SLF001
