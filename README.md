# Competitive Intel Agents

Evidence-first competitive intelligence workflow — **auditable, source-backed, role-bounded, and event-sourced by design**.

> This project is not trying to prove that four agents are magically smarter than one agent. A single agent can search, analyze, and write a report. The point here is different: turn competitive analysis into a controlled production workflow where every claim has evidence, every intermediate artifact is inspectable, every rejection can trigger bounded rework, and every run is recorded as an append-only event journal you can audit and project.

## Design Philosophy (Why This Is Not Just Another Multi-Agent Demo)

| What Everyone Else Does | What This Project Does |
|---|---|
| Let one agent search, reason, and write | **Role-bounded workflow**: Collector gathers sources, Analyst writes sourced claims, Writer drafts, Reviewer checks |
| Trust the final prose | **Evidence-first artifacts**: final report claims must trace to `source_ids` |
| Ask the same agent to review itself | **Independent reviewer feedback** routed back to the responsible stage |
| Rerun the whole prompt when something is wrong | **Bounded rework**: replace only the stale artifact and rerun downstream stages |
| Keep ad hoc logs | **Event-sourced journal**: every round has decision, tool calls, signals, and artifact ids |
| Compare exact generated text | **Golden replay metrics**: source coverage, schema completeness, rejections, rounds, tool calls |

These design choices come from real-world Agent Infra experience (Astra engine open-source contributions), ported here as a standalone system.

---

## Why Multi-Agent Here?

The value of this project is not "more agents means more intelligence." The value is engineering control.

A single agent can produce a competitive report, but it tends to blur responsibilities: it can fetch evidence, infer claims, write narrative, and judge quality in one opaque chain. That makes it hard to answer practical questions:

- Which source supports this claim?
- Did the writer invent facts that the collector never found?
- Can we fix one unsupported claim without rerunning the whole report?
- Did this change make our source coverage worse?
- Why did the system retry, abort, or ask for rework?

This system makes those questions first-class:

- `SourceArtifact` records what was collected.
- `AnalysisClaim` must carry `source_ids`.
- `ReportDraft` is built from claims, not raw hidden context.
- `ReviewFeedback` targets a specific agent and artifact.
- `RoundEvent` records each agent decision for audit and replay.

In other words: the agent runtime is the engine; this project is the domain-specific production line around it.

## Architecture

```
User Input (company / product / competitors / questions)
        │
        ▼
┌─────────────────────────────────────────────────┐
│              Orchestrator                       │
│   Builds run context, stores, profiles, DAG      │
│   Enforces role sequence and rework boundaries   │
│   Converts reviewer gaps into targeted plans     │
└────────────────────┬────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────┐
│ Collector Agent                                  │
│ Builds a research plan across product,           │
│ competitors, and question dimensions. Uses        │
│ search/fetch tools, persists full cleaned text,   │
│ and writes SourceArtifact metadata.               │
└────────────────────┬────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────┐
│ Content Store                                    │
│ Stores full fetched text under content_ref.       │
│ SourceArtifact keeps summary, content_ref,        │
│ content_hash, char_count, dimensions, quality.    │
└────────────────────┬────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────┐
│ Analyst Agent                                    │
│ Reads source metadata plus content excerpts/refs. │
│ Produces grounded AnalysisClaim objects with      │
│ explicit source_ids.                              │
└────────────────────┬────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────┐
│ Writer Agent                                     │
│ Reads claims, sources, content refs, request,     │
│ and prior feedback. Produces ReportDraft.         │
└────────────────────┬────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────┐
│           Quality Reviewer Agent                 │
│   Sees the user request, competitors, coverage    │
│   gaps, source metadata, report history, and      │
│   prior feedback. Rejects with routable feedback. │
└────────────────────┬────────────────────────────┘
                     │
              ┌──────┴──────┐
              ▼              ▼
           Approve        Reject
              │              │
              ▼              ▼
     Source-backed      ReworkLoop routes to
     Final Report       collector / analyst / writer
                              │
                              ▼
                     Targeted rerun downstream
```

The important loop is not "reviewer says no, rerun everything." It is:

1. Collector attempts broad evidence coverage for the product, competitors, and
   user questions.
2. Fetch tools persist full cleaned page text locally and return a compact
   summary plus `content_ref`.
3. Analyst and Writer receive source metadata, excerpts, and refs so they can
   work from evidence instead of snippets alone.
4. Reviewer checks whether the latest report satisfies the original user
   question, competitor coverage, coverage gaps, prior feedback, and report
   history.
5. If evidence is missing, ReworkLoop turns reviewer feedback into a targeted
   `collector_rework_plan`; Collector prioritizes that plan before generic
   collection and downstream stages rerun.

---

## Agent Reliability Layer

Every agent runs inside a **reliability harness** (ported from Astra engine design):

```
Agent Execution
      │
      ├─ Pre-Round: Check budget, check health
      ├─ LLM Call
      ├─ Post-Round:
      │    ├─ Stall Detection: N consecutive read-only rounds?
      │    ├─ Hallucination Tripwire: claims unsupported by tool output?
      │    ├─ Circuit Breaker: repeated identical tool calls → abort
      │    └─ Checkpoint: save state for recovery
      └─ Next Round or Terminate
```

| Mechanism | What It Catches |
|---|---|
| **Stall Detection** | Collector stuck on same page, Analyst re-reading same data |
| **Hallucination Tripwire** | Writer claims "X dominates market" but no source data supports it |
| **Circuit Breaker** | Any agent repeating identical tool calls 3+ rounds → abort with diagnostics |
| **Checkpoint Recovery** | Agent crashed mid-analysis → resume from last checkpoint, not from scratch |

### Harness Architecture

The harness separates **mechanism** (the round loop) from **policy** (the
reliability checks). `RuntimeHarness.run_round` only sequences a round; each
policy plugs in via a small `RoundHook` protocol (`before_round` / `after_round`)
and returns signals and/or a forced decision. Adding a new policy means
implementing a hook, not editing the core loop.

**Per-round flow:**

1. Run `before_round` hooks, then the agent's round, then execute its tool calls.
2. Run `after_round` hooks — each returns extra signals and/or a forced decision.
3. `_decide` reduces all signals to one decision: `continue` / `stop` / `retry` /
   `rework` / `abort` (a hard `abort`/`rework` forced by a hook wins).
4. Append one journal event; save a checkpoint (round + signals + memory snapshot).

**Built-in hooks** (each its own module under `harness/`):

- `CircuitBreaker` — aborts once an identical tool signature repeats `N` times,
  keyed per `(run_id, agent, tool, signature)` so concurrent runs stay isolated.
- `StallDetector` — flags read-only rounds (no completion, no tool calls, no
  artifacts, no rework request); `RetryBudget` then decides retry-vs-abort.
- `HallucinationTripwire` — structural check: a claim/report citing a
  `source_id`/`claim_id` that does not resolve forces an immediate abort. Zero
  cost (pure dict lookups), runs the moment an artifact lands.
- `CheckpointRecovery` — snapshots round state (including the previous round's
  tool results) so a crashed agent resumes from its last checkpoint, not from
  scratch.

Structural hallucination (dangling references) is caught here at zero cost; the
**semantic** check — does the source text actually support the claim — runs at
review time (`reviewer._verify_claim_support`) and writes an `accuracy` verdict
(`supported` / `partial` / `unsupported`) back onto a new claim version.

---

## Provenance & Audit

Every claim in the final report must be traceable:

```
Report claim: "Competitor X has 35% market share in APAC"
        │
        ▼
    Analyst Agent, Round 4
    → Inferred from data provided by Collector Agent
        │
        ▼
    Collector Agent, Round 2
    → web_fetch("https://example.com/market-report-2026")
    → Timestamp: 2026-06-03T14:22:01Z
    → Raw snippet: "Company X holds 35% of APAC market..."
```

**Journal structure** (per agent, per round):
```json
{
  "agent": "collector",
  "round": 2,
  "tool_call": {"name": "web_fetch", "args": {"url": "..."}},
  "tool_result_preview": "Company X holds 35%...",
  "timestamp": "2026-06-03T14:22:01Z",
  "causal_parent": "orchestrator.task_decomposition.round_0"
}
```

Every factual claim carries source ids, and `provenance.build_provenance_graph`
expands them into a full causal graph (`report → claim → source(url) → producing
event`) rebuilt from the journal and artifact stores. The graph renders as a
report appendix via `render_provenance_appendix`. No final factual claim is
emitted without source references.

---

## Quality Dimensions (Pass Criteria)

| Dimension | Metric | Target |
|---|---|---|
| **Completeness** | Required sections present (overview, features, pricing, SWOT, etc.) | 100% |
| **Source Coverage** | Factual claims backed by ≥1 source id | 100% |
| **Factual Accuracy** | Quality Reviewer pass rate | ≥ 90% |
| **Agent Health** | Tasks completed without circuit breaker trip | ≥ 95% |
| **Cost Efficiency** | Avg tokens per analysis | tracked, not gated |
| **Golden Regression** | Degradation on curated test cases | ≤ 5% |

---

## Golden Case Regression

A curated set of known-good inputs with expected output structure:

1. Run full pipeline on golden cases
2. Compare: did any agent stall? did quality reviewer reject more? did token cost spike?
3. Detect silent regressions before they hit users

```
tests/golden/
├── case_01_single_competitor/
│   ├── input.json       # {"company": "Notion", "market": "productivity"}
│   └── expected.json    # schema expectations, not exact text match
├── case_02_multi_competitor/
│   └── ...
└── ...
```

---

## Observability

Per-run dashboard, available both as a terminal snapshot and the React web console:

```
┌─────────────────────────────────────────────────────┐
│  Run: notion-competitive-analysis-20260603           │
│  Status: ✅ Complete   Duration: 3m42s               │
├─────────────────────────────────────────────────────┤
│  Collector │ ████████░░  8/10 rounds  │ Healthy     │
│  Analyst   │ ██████████ 10/15 rounds  │ Stall x1    │
│  Writer    │ ██████░░░░  5/8 rounds   │ Healthy     │
│  Reviewer  │ ██░░░░░░░░  2/4 reviews  │ 1 rework    │
├─────────────────────────────────────────────────────┤
│  Total Tokens: 48,200   Cost: ~$0.25                │
│  Sources Collected: 12   Claims Verified: 34/38     │
└─────────────────────────────────────────────────────┘
```

---

## REST API

A stdlib-only JSON API lives under `/api/`, served by the same `http.server`
process as the dashboard. Optional Bearer auth is enabled by setting
`CIA_API_TOKEN` (unset = open for local use); the token is compared in constant
time and the API fails closed on a misconfigured empty token.

| Method | Path | Description |
|---|---|---|
| POST | `/api/runs` | Create a run (`202` async for real runs, `201` sync for fake) |
| GET | `/api/runs` | Paginated run list (`limit` / `offset`, newest first) |
| GET | `/api/runs/{id}` | Run detail (status, report_id, feedback, caveats) |
| GET | `/api/runs/{id}/report` | Report JSON, or markdown via `Accept: text/markdown` |
| GET | `/api/runs/{id}/sources` | Collected sources |
| GET | `/api/runs/{id}/claims` | Analyst claims with cross-check `accuracy` |
| GET | `/api/runs/{id}/events` | Journal events (feeds the workflow map) |

Every response uses a stable envelope — `{"data": ..., "error": null}` on success,
`{"data": null, "error": {"code": ..., "message": ...}}` on failure — with a
machine-branchable `code` (`not_found`, `unauthorized`, `bad_request`, ...).

```bash
curl -H "Authorization: Bearer $CIA_API_TOKEN" \
  http://localhost:8080/api/runs/run_xxx/events
```

---

## Frontend (React + Mantine SPA)

A single-page console built with React 19 + TypeScript + Vite + Mantine, served
as static assets by the Python backend (no separate web server in production).

- **State**: React Query for server state (cache + polling), Zustand for the API token.
- **Routes**: Runs list (`/`), New run (`/new`), Run detail (`/runs/:id`).
- **Run detail tabs**: Workflow map · Sources · Claims · Report · Feedback · Raw JSON
  — the agent workflow is shown first so collaboration state is visible before raw artifacts.

```bash
cd frontend
npm install
npm run dev        # local dev server
npm run build      # tsc -b && vite build → frontend/dist (bundled into the Docker image)
```

---

## Deployment

The server is stdlib `http.server` (`ThreadingHTTPServer`) — no Flask/FastAPI —
and ships with production-friendly operational behavior:

- **Health probes**: `/health` (liveness, no I/O) and `/ready` (readiness, verifies the workspace).
- **Graceful shutdown**: SIGTERM/SIGINT drain the server and release the port cleanly.
- **Structured logs**: `CIA_LOG_FORMAT=json` emits one JSON object per line with `run_id` / `agent` / `round` context.

```bash
# Multi-stage Docker build: SPA (node) + Python runtime in one image
docker compose up --build
# → http://localhost:8080  (dashboard + /api + bundled SPA)
```

CI (`.github/workflows/ci.yaml`) runs the Python unit suite (`pytest`) and the
frontend type-check + build (`tsc -b && vite build`) on every PR and push to `main`.

---

## Tech Stack

- **Runtime**: Python 3.12+, standard library only for the server (no web framework)
- **LLM**: Anthropic Messages API (primary) / OpenAI-compatible (fallback), with a deterministic fake provider for tests
- **Storage**: SQLite + in-memory stores (artifacts, journal, checkpoints, workspace)
- **API**: stdlib `http.server` JSON REST under `/api/`, optional Bearer auth
- **Frontend**: React 19 + TypeScript + Vite + Mantine SPA (React Query + Zustand)
- **Observability**: structured JSON logging with run_id/agent/round context; `/health` + `/ready` probes
- **Delivery**: multi-stage Docker image (SPA bundled into the Python runtime), docker-compose, GitHub Actions CI
- **Testing**: pytest unit suite + golden case replay harness

---

## Project Structure

```
competitive-intel-agents/
├── src/competitive_intel_agents/
│   ├── agents/           # Collector, Analyst, Writer, Reviewer
│   ├── artifacts/        # Artifact store (in-memory and SQLite)
│   ├── cli/              # CLI (run/chat/dashboard/export/web/golden/runs)
│   ├── dashboard/        # Terminal dashboard snapshot
│   ├── export/           # Report export (markdown, JSON, HTML)
│   ├── golden/           # Golden replay runner and metrics
│   ├── harness/          # Hook-based reliability harness (circuit breaker, stall detector, tripwire, checkpoint, retry budget)
│   ├── journal/          # Append-only event journal (in-memory and SQLite)
│   ├── memory/           # Per-agent conversation history (multi-turn LLM memory)
│   ├── orchestrator/     # Pipeline orchestrator and agent DAG
│   ├── prompts/          # Structured agent prompts and output validators
│   ├── provenance/       # Causal provenance graph
│   ├── rework/           # Bounded, targeted rework loop
│   ├── runtime/          # Model/tool runtime, web tools, content store, rate limiter
│   ├── web/              # stdlib http.server dashboard + JSON REST API (web/api.py)
│   ├── workspace/        # Persistent local workspace
│   ├── logging.py        # Structured JSON/text logging
│   └── models.py         # Shared data contracts
├── frontend/             # React 19 + TypeScript + Vite + Mantine SPA
│   └── src/{api,routes,components,store}/
├── tests/
│   ├── golden/           # 5 golden cases for CI regression
│   ├── fixtures/         # Fake requests
│   └── unit/             # Unit tests (incl. harness/)
├── docs/
│   ├── learn/            # Chinese learning docs (00-39)
│   ├── modules/          # Module specs
│   ├── frontend/         # Frontend learning docs
│   ├── interview/        # Interview prep docs
│   └── troubleshooting.md
├── Dockerfile            # Multi-stage: build SPA (node) → install (python) → runner
├── docker-compose.yaml
├── .github/workflows/ci.yaml
├── scripts/demo.sh
├── config/agent_profiles.yaml
└── README.md
```

For incremental implementation, see the [Spec Coding Plan](docs/SPEC_CODING_PLAN.md). It breaks the system into small modules with goals, public contracts, tests, and done criteria.

## Local Usage

Run a one-shot fake pipeline:

```bash
PYTHONPATH=src python -m competitive_intel_agents.cli run \
  --input tests/fixtures/request.json \
  --config config/agent_profiles.yaml \
  --fake-model \
  --output out/report.md
```

Run an interactive terminal session:

```bash
PYTHONPATH=src python -m competitive_intel_agents.cli chat
```

Enable optional real Web collection for run or chat. In workspace mode, fetched
pages are cleaned and persisted so downstream agents can use `content_ref`
instead of relying only on short snippets:

```bash
PYTHONPATH=src python -m competitive_intel_agents.cli run \
  --input tests/fixtures/request.json \
  --workspace .competitive-intel \
  --real-web \
  --show-dashboard
```

Persist a run and inspect it later:

```bash
PYTHONPATH=src python -m competitive_intel_agents.cli run \
  --input tests/fixtures/request.json \
  --workspace .competitive-intel \
  --show-dashboard

PYTHONPATH=src python -m competitive_intel_agents.cli runs \
  --workspace .competitive-intel

PYTHONPATH=src python -m competitive_intel_agents.cli dashboard \
  --run-id run_xxx \
  --workspace .competitive-intel
```

Export a completed run:

```bash
PYTHONPATH=src python -m competitive_intel_agents.cli export \
  --run-id <run_id> \
  --format markdown|json|html \
  --workspace .competitive-intel \
  --output report.md
```

Run the golden regression suite:

```bash
PYTHONPATH=src python -m competitive_intel_agents.cli golden \
  --root tests/golden
```

Start a local web dashboard. Run details show the Agent Workflow first, then the
tables, so the collaboration state is visible before the raw artifacts:

```bash
PYTHONPATH=src python -m competitive_intel_agents.cli web \
  --workspace .competitive-intel \
  --port 8080
```

Run the full demo script:

```bash
bash scripts/demo.sh
```

If editable install fails because of a system Python or certificate issue, the
`PYTHONPATH=src python -m ...` form is the supported fallback.

Provider-backed model runtime is available behind environment configuration.
By default the project uses deterministic fake model output.

Option A: local JSON config (recommended for repeated local runs):

```bash
cp config/model.example.json config/model.json
# Edit config/model.json and fill provider, endpoint, api_key, and model.

PYTHONPATH=src python -m competitive_intel_agents.cli chat \
  --workspace .competitive-intel \
  --real-web \
  --real-model
```

`config/model.json` is ignored by git so your API key stays local.
Supported provider values:

- `openai-compatible`: endpoint should be a chat completions URL such as `/v1/chat/completions`.
- `anthropic-compatible`: endpoint should be the API host root; the code appends `/v1/messages`.

Option B: environment variables:

```bash
export CIA_MODEL_PROVIDER=openai-compatible
export CIA_MODEL_ENDPOINT=https://api.example.com/v1/chat/completions
export CIA_MODEL_API_KEY=your_api_key
export CIA_MODEL_NAME=your_model_name
```

---

## Quickstart

```bash
# Clone and enter the project
git clone https://github.com/Torrent2002/competitive-intel-agents.git
cd competitive-intel-agents

# Option A: Venv + editable install
python3 -m venv .venv && source .venv/bin/activate && pip install -e .

# Option B: PYTHONPATH (no install)
export PYTHONPATH=src

# Run the demo
bash scripts/demo.sh

# Or run individual commands
competitive-intel run --input tests/fixtures/request.json --show-dashboard
competitive-intel chat
competitive-intel web --port 8080

# Or run the whole stack (API + bundled SPA) in Docker
docker compose up --build   # → http://localhost:8080
```

See [troubleshooting](docs/troubleshooting.md) for common issues.

---

## Project Status

**V1 (current)**: Full role-bounded pipeline with — hook-based reliability harness (circuit breaker, stall detection, structural hallucination tripwire, checkpoint recovery); evidence chain with semantic claim↔source cross-check (`accuracy` verdicts); bounded, targeted rework; event-sourced journal + causal provenance graph; CLI suite (run/chat/dashboard/export/web/golden/runs) and persistent workspace; stdlib JSON REST API with optional Bearer auth, `/health` + `/ready` probes, and SIGTERM graceful shutdown; React 19 + Mantine SPA console; structured JSON logging with run_id context; multi-stage Docker image + docker-compose + GitHub Actions CI; plus per-agent model config, agent conversation memory, global wall-clock timeout, per-engine rate limiting, and an `approved_with_caveats` soft-terminal state.

**Phase 1**: Role-bounded artifact pipeline — source collection, sourced claims, structured draft, reviewer gate, round journaling, budget checks, repeated-tool circuit breaker.

**Phase 2**: Reliability layer — stall detection, checkpoint recovery per agent, retry policies, integrated rework orchestration.

**Phase 3**: Provenance — full causal chain, audit trail, claim-to-source traceability.

**Phase 4**: Quality system — structured reviewer feedback loop, golden case regression (5 cases).

---

## Inspiration

Design patterns drawn from [Astra Engine](https://github.com/matrixorigin/astra-suite) open-source contributions:
- Harness signal system & behavior verification
- Circuit breaker with progress-aware stall detection
- Journal-based event sourcing for audit
- Checkpoint injection for autonomous recovery
