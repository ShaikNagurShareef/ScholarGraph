"""Tool definitions. One registry feeds the agent loop, the API and (later) the MCP server."""

from __future__ import annotations

from pydantic import BaseModel, Field
from sqlalchemy import func, select

from .. import external as ext
from .. import graph as G
from ..db import Analysis, Claim, Equation, Job, Paper, Result, Theorem, Workspace
from ..retrieval import search_chunks
from .core import REGISTRY, ToolContext, read_skill, run_agent


class SearchArgs(BaseModel):
    query: str
    paper_id: str | None = None
    k: int = 8


@REGISTRY.register("search_chunks", "Hybrid (full-text + vector) search over paper chunks in this workspace. "
                   "Returns chunk ids to cite as [chunk:<id>].", SearchArgs)
def t_search_chunks(ctx: ToolContext, a: SearchArgs):
    with ctx.db_factory() as db:
        hits = search_chunks(db, ctx.workspace_id, a.query, paper_id=a.paper_id, k=min(a.k, 12))
    for h in hits:
        ctx.citations[h["chunk_id"]] = {"paper_id": h["paper_id"], "paper_title": h["paper_title"],
                                        "section": h["section"], "page": h["page"], "quote": h["text"][:1200]}
    return [{"chunk_id": h["chunk_id"], "paper": h["paper_title"], "section": h["section"], "page": h["page"],
             "text": h["text"][:1800]} for h in hits]


class Empty(BaseModel):
    pass


@REGISTRY.register("list_papers", "List papers in the workspace corpus.", Empty)
def t_list_papers(ctx: ToolContext, a: Empty):
    with ctx.db_factory() as db:
        ps = db.scalars(select(Paper).where(Paper.workspace_id == ctx.workspace_id)).all()
        return [{"paper_id": p.id, "title": p.title, "year": p.year, "status": p.status, "tldr": p.tldr} for p in ps]


class PaperArgs(BaseModel):
    paper_id: str


@REGISTRY.register("get_paper", "Metadata, TL;DR, problem, verified claims and results of one paper.", PaperArgs)
def t_get_paper(ctx: ToolContext, a: PaperArgs):
    with ctx.db_factory() as db:
        p = db.get(Paper, a.paper_id)
        if not p or p.workspace_id != ctx.workspace_id:
            return "paper not found"
        claims = db.scalars(select(Claim).where(Claim.paper_id == p.id)).all()
        results = db.scalars(select(Result).where(Result.paper_id == p.id)).all()
        return {"title": p.title, "authors": p.authors, "year": p.year, "venue": p.venue, "tldr": p.tldr,
                "problem": p.problem_statement, "abstract": p.abstract[:2000],
                "claims": [{"kind": c.kind, "text": c.text, "page": c.page, "verified": c.verified} for c in claims],
                "results": [{"method": r.method, "dataset": r.dataset, "metric": r.metric, "value": r.value,
                             "proposed": r.is_proposed} for r in results][:40]}


@REGISTRY.register("get_equations", "Equation inventory (LaTeX, role, symbols, dependencies) and theorems of a paper.",
                   PaperArgs)
def t_get_equations(ctx: ToolContext, a: PaperArgs):
    with ctx.db_factory() as db:
        eqs = db.scalars(select(Equation).where(Equation.paper_id == a.paper_id,
                                                Equation.workspace_id == ctx.workspace_id)).all()
        ths = db.scalars(select(Theorem).where(Theorem.paper_id == a.paper_id)).all()
        return {"equations": [{"label": e.label, "latex": e.latex, "role": e.role, "page": e.page,
                               "symbols": e.symbols, "depends_on": e.depends_on, "description": e.description}
                              for e in eqs],
                "theorems": [{"kind": t.kind, "label": t.label, "statement": t.statement,
                              "assumptions": t.assumptions} for t in ths]}


class ClaimsArgs(BaseModel):
    paper_id: str | None = None
    kind: str | None = Field(None, description="contribution|empirical|theoretical|methodological|limitation")


@REGISTRY.register("get_claims", "Verified claims across the corpus or for one paper, optionally by kind.", ClaimsArgs)
def t_get_claims(ctx: ToolContext, a: ClaimsArgs):
    with ctx.db_factory() as db:
        q = select(Claim, Paper.title).join(Paper, Paper.id == Claim.paper_id).where(
            Claim.workspace_id == ctx.workspace_id, Claim.verified.is_(True))
        if a.paper_id:
            q = q.where(Claim.paper_id == a.paper_id)
        if a.kind:
            q = q.where(Claim.kind == a.kind)
        return [{"paper": t, "kind": c.kind, "text": c.text, "page": c.page, "section": c.section}
                for c, t in db.execute(q.limit(80)).all()]


class MatrixArgs(BaseModel):
    dataset: str | None = None
    metric: str | None = None


@REGISTRY.register("results_matrix", "Method x dataset x metric results table across the corpus.", MatrixArgs)
def t_results_matrix(ctx: ToolContext, a: MatrixArgs):
    with ctx.db_factory() as db:
        q = select(Result, Paper.title, Paper.year).join(Paper, Paper.id == Result.paper_id).where(
            Result.workspace_id == ctx.workspace_id)
        if a.dataset:
            q = q.where(Result.dataset.ilike(f"%{a.dataset}%"))
        if a.metric:
            q = q.where(Result.metric.ilike(f"%{a.metric}%"))
        return [{"paper": t, "year": y, "method": r.method, "dataset": r.dataset, "metric": r.metric,
                 "value": r.value, "setting": r.setting, "proposed": r.is_proposed, "verified": r.verified}
                for r, t, y in db.execute(q.limit(150)).all()]


class GraphArgs(BaseModel):
    op: str = Field(description="neighbourhood | path | similar_papers | central_concepts | stats")
    node: str | None = Field(None, description="node id or a label to fuzzy-match")
    target: str | None = None
    depth: int = 1


@REGISTRY.register("graph_query", "Query the semantic graph: neighbourhood, shortest path between two concepts, "
                   "similar papers (weighted Jaccard), central concepts, stats.", GraphArgs)
def t_graph_query(ctx: ToolContext, a: GraphArgs):
    with ctx.db_factory() as db:
        g = G.build_graph(db, ctx.workspace_id)
    if a.op == "stats":
        return {"nodes": g.number_of_nodes(), "edges": g.number_of_edges()}
    if a.op == "central_concepts":
        return G.centrality(g)
    src = G.find_node(g, a.node or "")
    if not src:
        return f"node not found: {a.node}"
    if a.op == "neighbourhood":
        return G.neighbourhood(g, src, depth=min(a.depth, 2))
    if a.op == "similar_papers":
        return G.similar_papers(g, src)
    if a.op == "path":
        dst = G.find_node(g, a.target or "")
        path = G.shortest_path(g, src, dst) if dst else []
        return [{"id": n, "label": g.nodes[n].get("label"), "type": g.nodes[n].get("type")} for n in path]
    return f"unknown op {a.op}"


class LitArgs(BaseModel):
    query: str
    before_year: int | None = None


@REGISTRY.register("search_literature", "Search external literature (OpenAlex) for papers outside the corpus.",
                   LitArgs, {"network"})
def t_search_literature(ctx: ToolContext, a: LitArgs):
    return [{"title": w["title"], "year": w["year"], "doi": w["doi"], "venue": w["venue"],
             "abstract": (w["abstract"] or "")[:600], "cited_by": w["cited_by_count"]}
            for w in ext.openalex_search(a.query, before_year=a.before_year, limit=8)]


class SkillArgs(BaseModel):
    name: str


@REGISTRY.register("load_skill", "Load a skill playbook (e.g. a venue review form or the math audit checklist).",
                   SkillArgs)
def t_load_skill(ctx: ToolContext, a: SkillArgs):
    return read_skill(a.name)


class RememberArgs(BaseModel):
    note: str


@REGISTRY.register("remember", "Append a note to the workspace project memory (RESEARCH.md).", RememberArgs, {"write"})
def t_remember(ctx: ToolContext, a: RememberArgs):
    with ctx.db_factory() as db:
        ws = db.get(Workspace, ctx.workspace_id)
        ws.research_md = (ws.research_md or "") + f"\n- {a.note.strip()}"
        db.commit()
    return "saved"


class IngestArgs(BaseModel):
    source: str = Field(description="arXiv id, DOI, or PDF URL")


@REGISTRY.register("ingest", "Add a paper to the corpus (runs in the background).", IngestArgs, {"write", "network"})
def t_ingest(ctx: ToolContext, a: IngestArgs):
    from ..jobs import enqueue_ingest

    with ctx.db_factory() as db:
        pid, jid = enqueue_ingest(db, ctx.workspace_id, a.source)
    return {"paper_id": pid, "job_id": jid, "status": "queued"}


class AnalysisArgs(BaseModel):
    kind: str = Field(description="math | novelty | review | repos | litreview | buildon")
    paper_id: str | None = None
    venue: str | None = None
    topic: str | None = None


@REGISTRY.register("run_analysis", "Queue a stored analyzer pipeline (math, novelty, review, repos, litreview, "
                   "buildon). Returns an analysis id.", AnalysisArgs, {"write"})
def t_run_analysis(ctx: ToolContext, a: AnalysisArgs):
    from ..jobs import enqueue_analysis

    with ctx.db_factory() as db:
        aid, jid = enqueue_analysis(db, ctx.workspace_id, a.kind, a.paper_id,
                                    {"venue": a.venue, "topic": a.topic})
    return {"analysis_id": aid, "job_id": jid}


class GetAnalysisArgs(BaseModel):
    paper_id: str
    kind: str


@REGISTRY.register("get_analysis", "Fetch the latest stored analysis report of a kind for a paper.", GetAnalysisArgs)
def t_get_analysis(ctx: ToolContext, a: GetAnalysisArgs):
    with ctx.db_factory() as db:
        an = db.scalars(select(Analysis).where(Analysis.paper_id == a.paper_id, Analysis.kind == a.kind,
                                               Analysis.status == "done").order_by(Analysis.created_at.desc())).first()
        return an.markdown[:10000] if an else "no analysis of that kind yet"


class DelegateArgs(BaseModel):
    agent: str = Field(description="librarian | mathematician | novelty | reviewer | repo_scout | lit_reviewer | builder")
    task: str


@REGISTRY.register("delegate", "Delegate a sub-task to a specialist subagent with a fresh context; returns its report.",
                   DelegateArgs)
def t_delegate(ctx: ToolContext, a: DelegateArgs):
    sub = ctx.__class__(db_factory=ctx.db_factory, workspace_id=ctx.workspace_id, user_id=ctx.user_id,
                        session_id=ctx.session_id, mode=ctx.mode, emit=ctx.emit, citations=ctx.citations,
                        usage=ctx.usage, tool_calls=ctx.tool_calls, depth=ctx.depth + 1)
    ctx.emit("step", {"type": "status", "name": a.agent, "summary": f"delegated: {a.task[:200]}"})
    report = run_agent(sub, a.agent, a.task)
    ctx.tool_calls = sub.tool_calls
    return report


@REGISTRY.register("corpus_stats", "Counts of papers, claims, equations and results; quick coverage overview.", Empty)
def t_corpus_stats(ctx: ToolContext, a: Empty):
    with ctx.db_factory() as db:
        def n(m):
            return db.scalar(select(func.count()).select_from(m).where(m.workspace_id == ctx.workspace_id))
        return {"papers": n(Paper), "claims": n(Claim), "equations": n(Equation), "results": n(Result),
                "jobs_pending": db.scalar(select(func.count()).select_from(Job).where(
                    Job.workspace_id == ctx.workspace_id, Job.status.in_(["queued", "running"])))}
