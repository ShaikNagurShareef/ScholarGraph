# ScholarGraph

Turn papers into a cited, typed research graph, then run specialist agents on it.

**App** https://scholargraph-gamma.vercel.app · **API** https://scholargraph-api.vercel.app/docs

## What it does

| | |
|---|---|
| Ingest | arXiv ID, DOI, OpenReview, PDF URL or upload → chunks with section/page, concepts, claims, results, equations, repos |
| Evidence | Every claim/result carries a verbatim quote verified against the text; unverified rows are marked low-confidence |
| Graph | Typed multigraph (papers, concepts, claims, equations, repos), Louvain communities, shortest paths, GraphML / JSON-LD export |
| Ask | Lead agent + 7 subagents over a typed tool registry; answers cite `[C1]` chunks, then a citation checker re-reads each one |
| Analyzers | Math audit (static + SymPy), novelty vs. prior art, venue peer review (6 forms, 3 modes), repo scout + repo map, literature review, build-on plan |
| Tenancy | Orgs → workspaces → roles (owner/admin/editor/viewer), workspace-scoped API keys, audit log, rate limits |

## Architecture

```
web/ (Next.js, Vercel) ──HTTPS/SSE──▶ backend/ (FastAPI, Vercel Python) ──▶ Neon Postgres + pgvector
                                         │  harness: loop · registry · hooks · permissions · sessions
                                         │  ingest · retrieval (FTS + vector, RRF) · graph · analyzers
                                         └▶ Gemini (generation + embeddings) · arXiv · OpenAlex · GitHub · HF
Job queue: Postgres (SKIP LOCKED). Workers: in-process (Docker), or serverless drain (UI + GitHub Actions cron).
```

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
| `GITHUB_TOKEN` | Optional, raises GitHub search limits |

## Tests

```bash
cd backend && TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/scholargraph uv run pytest
```

## Roadmap

Ontology engine (property induction, reconciliation, review queue, versioning, `corpus_check`, text-to-SQL) · MCP server · paper-to-code alignment on cloned repos · Postgres RLS · SSO/OIDC · eval suite · GROBID / LaTeX-source parsing.
