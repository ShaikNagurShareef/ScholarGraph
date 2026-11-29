# ScholarGraph

**Research intelligence, with receipts.** ScholarGraph turns papers into a cited, typed knowledge graph and runs specialist agents on it: verified claims, audited math, novelty verdicts, venue-grade reviews, and paper-to-code maps.

**App** https://scholargraph-gamma.vercel.app · **API** https://scholargraph-api.vercel.app/docs

<a href="https://github.com/ShaikNagurShareef/ScholarGraph/releases/download/v0.2.0/ScholarGraph-demo.mp4"><img src="docs/demo-poster.png" alt="ScholarGraph product walkthrough (4 min)" width="100%"/></a>

▶ **[Watch the 4-minute product walkthrough](https://github.com/ShaikNagurShareef/ScholarGraph/releases/download/v0.2.0/ScholarGraph-demo.mp4)** (1920×1200 MP4, narrated). It shows ingest, the annotated PDF, the research dossier, the analyzers, the knowledge graph, a cited research query, the agent audit trail and the admin console.

## What it does

| Capability | Details |
|---|---|
| **Ingest** | Sources: arXiv ID, DOI, OpenReview, PDF URL or upload. Output: section- and page-aware chunks, concepts, claims, results, equations and repositories |
| **Evidence** | Every claim and result carries a verbatim quote that is checked against the source text. Rows that fail the check are flagged and given low confidence |
| **Annotated PDF** | Claims, limitations, results, equations, figures and tables are highlighted on the original PDF. Each highlight shows a one-line explanation on hover, and the annotated PDF can be downloaded |
| **Knowledge graph** | Typed multigraph of papers, concepts, claims, equations and repositories. Supports Louvain communities, shortest paths, and GraphML / JSON-LD export |
| **Research query** | A lead agent and 7 subagents work over a typed tool registry. Answers cite exact chunks as `[C1]`, and a checker re-reads each cited chunk |
| **Analyzers** | Math audit (static checks + SymPy), novelty against prior art, venue peer review (6 forms, 3 modes), repo scout with a repo map, literature review, build-on plan |
| **Governance** | Orgs → workspaces → roles, workspace-scoped API keys, a full audit trail of every agent step, an audit log, an admin console, and rate limits |

---

## Harness architecture

The runtime has eight layers. Every request enters through an interface, passes authentication, tenancy and rate limiting, and then runs either live (agent queries streamed over SSE) or in the background (ingest and analyzer jobs). Agents and pipelines read and write one warehouse and graph through typed tools. Every step is recorded.

<p align="center"><img src="docs/architecture/harness.svg" alt="ScholarGraph harness architecture" width="100%"/></p>

| Layer | Responsibility |
|---|---|
| **Interfaces** | The web app, CLI and REST clients all call the same API and tool registry, so a capability added once is available everywhere |
| **API and governance** | Every request is authenticated (JWT or workspace API key) and scoped to a tenant (orgs → workspaces → roles). Requests are rate-limited, mutations are written to the audit log, and platform admins can inspect any tenant |
| **Execution** | Interactive queries stream agent steps over SSE. Ingest and analyzers run as idempotent jobs on a Postgres queue (`SKIP LOCKED`) with retries and stale-job recovery. Workers run as threads (Docker) or as a serverless drain |
| **Agent harness** | Agent loop, typed tool registry, pre/post hooks, permission modes, markdown subagents, skills, project memory, context clipping and compaction, and the citation guard |
| **Pipelines** | Ingestion: resolve → parse → structured extraction → quote verification → canonicalization → embeddings → PDF annotation. Analyzers: deterministic pipelines of structured model calls whose outputs are stored as reports |
| **Knowledge layer** | One warehouse is the system of record. Hybrid retrieval and a typed graph view are built on top of it |
| **Models** | Gemini by default behind a provider protocol, with a global rate limiter, retries and per-session token metering |
| **External sources** | Metadata, prior art and code discovery, fetched through a client that blocks private addresses |

---

## Agentic architecture

A research query runs through a lead agent. The agent plans, calls typed tools (read-only tools in parallel, writes in order), delegates focused work to specialist subagents with fresh context, and returns an answer only after its citations are verified. Every step is written to an append-only session log, which feeds the agent audit trail.

<p align="center"><img src="docs/architecture/agentic.svg" alt="ScholarGraph agentic architecture" width="100%"/></p>

| Element | How it works |
|---|---|
| **Structured steps** | Each turn the model returns `{thought, tool_calls[], final_answer}` through a schema, so the loop doesn't depend on a provider's native function-calling |
| **Parallel reads, ordered writes** | Read-only tools in a turn run concurrently. Tools tagged write or network run in sequence after the pre-tool hooks approve them |
| **Hooks and permissions** | The budget guard caps tool calls per session. Permission modes (`auto` / `ask` / `readonly`) gate write, network and clone tools. The provenance logger records every call and its result |
| **Delegation** | `delegate(agent, task)` starts a subagent defined in `agents/*.md` (name, tools, model tier). It runs with fresh context and scoped tools, returns a report rather than its transcript, and shares the session's citation registry and budget |
| **Context management** | Tool results over 12k characters become a handle plus a summary. Transcripts over the limit are compacted by the fast model. Project memory (`RESEARCH.md`) is injected into every agent |
| **Citation integrity** | The answer may cite only chunk ids actually retrieved in the session. A second pass checks that each cited chunk supports its sentence |
| **Auditability** | Every agent start, step, tool call, answer, error and token count is written to `session_events`. The Agent activity page and the admin console read this log |

---

## Run locally

```bash
GEMINI_API_KEY=... docker compose up --build    # web :3000, api :7860, postgres :5432
```

Backend only: `cd backend && uv sync && uv run uvicorn scholargraph.api:app --port 7860`

## CLI

```bash
export SG_API_URL=https://scholargraph-api.vercel.app SG_API_KEY=sg_... SG_WORKSPACE=<id>
uv run sg ingest 1706.03762
uv run sg ask "What does scaled dot-product attention assume?"
uv run sg review <paper_id> --venue iclr
uv run sg litreview "efficient attention"
```

## Configuration

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres with pgvector |
| `GEMINI_API_KEY` | Gemini API key |
| `SG_MODEL_LEAD` / `SG_MODEL_FAST` | Model per role (default `gemini-3.8-flash` / `gemini-3.5-flash-lite`) |
| `SG_LLM_RPM` | Global request budget per minute |
| `JWT_SECRET`, `CORS_ORIGINS`, `CRON_SECRET` | Auth, allowed origins, worker trigger |
| `ADMIN_EMAILS` | Comma-separated platform administrators |
| `GITHUB_TOKEN` | Optional, raises GitHub search limits |

## Tests

```bash
cd backend && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/scholargraph uv run pytest
```

Figures are generated by [`docs/architecture/build_figures.py`](docs/architecture/build_figures.py) (`python docs/architecture/build_figures.py`).

## Roadmap

Ontology engine (property induction, reconciliation, review queue, versioning, `corpus_check`, text-to-SQL) · MCP server · paper-to-code alignment on cloned repos · Postgres RLS · SSO/OIDC · eval suite · GROBID / LaTeX-source parsing · object storage for large PDFs.
