"""Analyzers: deterministic pipelines of structured model calls whose outputs are stored in `analyses`.

Later analyzers read earlier reports (review reads math + novelty + repos; build-on reads lit-review gaps + repos).
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field
from rapidfuzz import fuzz
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import external as ext
from . import graph as G
from .config import get_settings
from .db import Analysis, Claim, Equation, Paper, Repository, Result, Theorem
from .harness.core import ToolContext, cite_check, finalize_citations, read_skill
from .llm import get_provider
from .retrieval import search_chunks


def _paper_ctx(db: Session, p: Paper, max_chars: int = 120_000) -> str:
    full = db.scalar(select(Paper.full_text).where(Paper.id == p.id)) or ""
    return f"TITLE: {p.title}\nAUTHORS: {', '.join(p.authors or [])}\nYEAR: {p.year}\n\n{full[:max_chars]}"


def _latest(db: Session, paper_id: str, kind: str) -> Analysis | None:
    return db.scalars(select(Analysis).where(Analysis.paper_id == paper_id, Analysis.kind == kind,
                                             Analysis.status == "done").order_by(Analysis.created_at.desc())).first()


# ================================================================== MATH
SYMPY_SCRIPT = r"""
import json, sys, signal
signal.alarm(4)
from sympy.parsing.latex import parse_latex
from sympy import simplify
out = []
for item in json.loads(sys.stdin.read()):
    tex = item["latex"].replace("\\\\", " ").replace("&", "").strip()
    r = {"label": item["label"], "parsed": False, "free_symbols": [], "identity_holds": None, "error": None}
    try:
        lhs_rhs = tex.split("=")
        if len(lhs_rhs) == 2 and "\\begin" not in tex:
            l, rr = parse_latex(lhs_rhs[0]), parse_latex(lhs_rhs[1])
            r["parsed"] = True
            r["free_symbols"] = sorted(str(s) for s in (l.free_symbols | rr.free_symbols))
            try:
                r["identity_holds"] = bool(simplify(l - rr) == 0)
            except Exception:
                r["identity_holds"] = None
        else:
            e = parse_latex(tex)
            r["parsed"] = True
            r["free_symbols"] = sorted(str(s) for s in e.free_symbols)
    except Exception as ex:
        r["error"] = type(ex).__name__
    out.append(r)
print(json.dumps(out))
"""


def symbolic_check(equations: list[dict], timeout: int = 20) -> list[dict]:
    """Parse LaTeX with SymPy in a separate, time-limited process (no eval of untrusted strings)."""
    try:
        p = subprocess.run([sys.executable, "-c", SYMPY_SCRIPT], input=json.dumps(equations[:40]),
                           capture_output=True, text=True, timeout=timeout)
        return json.loads(p.stdout) if p.returncode == 0 and p.stdout.strip() else [{"error": p.stderr[-300:]}]
    except subprocess.TimeoutExpired:
        return [{"error": "symbolic check timed out"}]


def static_checks(eqs: list[Equation], theorems: list[Theorem]) -> dict:
    meanings: dict[str, set[str]] = {}
    for e in eqs:
        for s in e.symbols or []:
            meanings.setdefault(s.get("symbol", ""), set()).add(s.get("meaning", "").lower().strip())
    overloaded = {k: sorted(v) for k, v in meanings.items() if len(v) > 1 and k and
                  max(fuzz.token_set_ratio(a, b) for a in v for b in v if a != b) < 60}
    labels = {e.label for e in eqs if e.label}
    dangling = [{"equation": e.label, "missing": [d for d in e.depends_on if d not in labels]}
                for e in eqs if any(d not in labels for d in (e.depends_on or []))]
    orphan_derived = [e.label or e.latex[:40] for e in eqs if e.role == "derived" and not e.depends_on]
    no_symbols = [e.label or e.latex[:40] for e in eqs if not e.symbols]
    return {"overloaded_symbols": overloaded, "dangling_dependencies": dangling,
            "derived_without_dependencies": orphan_derived, "equations_without_symbol_table": no_symbols,
            "theorems_without_assumptions": [t.label or t.statement[:60] for t in theorems if not t.assumptions]}


class DerivStep(BaseModel):
    equation: str
    step: str = Field(description="quoted step or equation")
    verdict: Literal["valid", "valid_with_unstated_assumption", "gap", "error"]
    explanation: str


class MathAudit(BaseModel):
    core_idea: str
    standard_parts: list[str] = Field(description="standard pieces with the textbook/prior work they come from")
    new_parts: list[str]
    unstated_assumptions: list[str]
    steps: list[DerivStep]
    overall_assessment: str


def analyze_math(db: Session, ctx: ToolContext, p: Paper, opts: dict) -> tuple[dict, str]:
    eqs = db.scalars(select(Equation).where(Equation.paper_id == p.id)).all()
    ths = db.scalars(select(Theorem).where(Theorem.paper_id == p.id)).all()
    static = static_checks(eqs, ths)
    sym = symbolic_check([{"label": e.label, "latex": e.latex} for e in eqs])
    inv = [{"label": e.label, "latex": e.latex, "role": e.role, "symbols": e.symbols, "depends_on": e.depends_on}
           for e in eqs]
    audit: MathAudit = get_provider().generate(
        f"{read_skill('math-audit')}\n\nEQUATION INVENTORY:\n{json.dumps(inv)[:30000]}\n\nTHEOREMS:\n"
        f"{json.dumps([{'label': t.label, 'statement': t.statement, 'assumptions': t.assumptions} for t in ths])[:8000]}"
        f"\n\nSTATIC CHECKS:\n{json.dumps(static)}\n\nPAPER:\n{_paper_ctx(db, p, 90_000)}",
        system="You are a meticulous mathematician auditing a paper's derivations. Be precise; quote steps.",
        schema=MathAudit, usage=ctx.usage)
    md = [f"# Math audit — {p.title}", "", f"**Core idea.** {audit.core_idea}", "",
          f"**Overall.** {audit.overall_assessment}", "", "## Equation inventory", "",
          "| Eq. | Role | LaTeX | Depends on |", "|---|---|---|---|"]
    bar = "\\vert "
    for e in eqs:
        tex = e.latex[:120].replace("|", bar).replace("\n", " ")
        md.append(f"| {e.label or '–'} | {e.role} | ${tex}$ | {', '.join(e.depends_on or [])} |")
    md += ["", "## Static checks", ""]
    for k, v in static.items():
        md.append(f"- **{k.replace('_', ' ')}**: {json.dumps(v) if v else 'none'}")
    parsed = sum(1 for s in sym if s.get("parsed"))
    md += ["", "## Symbolic checks (SymPy)", "", f"Parsed {parsed}/{len(sym)} equations cleanly; "
           "unparsed equations are not judged symbolically.", "", "## Derivation audit", "",
           "| Eq. | Verdict | Step | Explanation |", "|---|---|---|---|"]
    icon = {"valid": "✅", "valid_with_unstated_assumption": "🟡", "gap": "🟠", "error": "❌"}
    for s in audit.steps:
        md.append(f"| {s.equation} | {icon[s.verdict]} {s.verdict} | {s.step[:160].replace('|', '/')} | "
                  f"{s.explanation.replace('|', '/')} |")
    md += ["", "## Standard vs new", "", *[f"- Standard: {x}" for x in audit.standard_parts],
           *[f"- **New:** {x}" for x in audit.new_parts], "", "## Unstated assumptions", "",
           *[f"- {x}" for x in audit.unstated_assumptions or ["none found"]]]
    return {"audit": audit.model_dump(), "static": static, "symbolic": sym}, "\n".join(md)


# ================================================================== NOVELTY
class Contribution(BaseModel):
    id: str
    type: Literal["problem", "method_component", "theory_result", "dataset_benchmark", "empirical_finding"]
    statement: str
    search_queries: list[str]


class Decomposition(BaseModel):
    contributions: list[Contribution]


class Delta(BaseModel):
    contribution_id: str
    verdict: Literal["novel", "novel_combination", "incremental", "anticipated"]
    closest_prior_work: str
    difference: str
    confidence: Literal["high", "medium", "low"]


class NoveltyJudgement(BaseModel):
    deltas: list[Delta]
    overall: str
    missing_citations: list[str] = Field(description="relevant prior work the paper fails to cite")


def analyze_novelty(db: Session, ctx: ToolContext, p: Paper, opts: dict) -> tuple[dict, str]:
    llm = get_provider()
    dec: Decomposition = llm.generate(
        f"Decompose this paper into 3-7 atomic contributions; for each give 2 search queries for prior art.\n\n"
        f"{_paper_ctx(db, p, 60_000)}", schema=Decomposition, model=get_settings().sg_model_fast, usage=ctx.usage)
    cutoff = (p.year - 1) if p.year else None
    g = G.build_graph(db, p.workspace_id)
    similar = G.similar_papers(g, f"paper:{p.id}", k=5)
    candidates: dict[str, list[dict]] = {}

    def fetch(c: Contribution) -> tuple[str, list[dict]]:
        hits: list[dict] = []
        for q in c.search_queries[:2]:
            hits += ext.openalex_search(q, before_year=cutoff, limit=5)
        seen, uniq = set(), []
        for h in hits:
            if h["title"] and h["title"].lower() not in seen and fuzz.ratio(h["title"], p.title) < 90:
                seen.add(h["title"].lower())
                uniq.append({"title": h["title"], "year": h["year"], "abstract": (h["abstract"] or "")[:500],
                             "cited_by": h["cited_by_count"]})
        return c.id, uniq[:8]

    with ThreadPoolExecutor(max_workers=4) as ex:
        for cid, hits in ex.map(fetch, dec.contributions):
            candidates[cid] = hits
    judge: NoveltyJudgement = llm.generate(
        "Judge each contribution against its prior-art candidates. If fewer than 3 candidates were retrieved, "
        "confidence must be 'low'. Name the closest prior work and the specific difference.\n\n"
        f"PAPER: {p.title} ({p.year})\nABSTRACT: {p.abstract[:2000]}\n\nCONTRIBUTIONS:\n"
        f"{json.dumps([c.model_dump() for c in dec.contributions])}\n\nCANDIDATES (external, before {cutoff}):\n"
        f"{json.dumps(candidates)[:40000]}\n\nSIMILAR PAPERS IN CORPUS:\n{json.dumps(similar)}",
        schema=NoveltyJudgement, usage=ctx.usage)
    for d in judge.deltas:
        if len(candidates.get(d.contribution_id, [])) < 3:
            d.confidence = "low"
    byid = {c.id: c for c in dec.contributions}
    md = [f"# Novelty profile — {p.title}", "", f"**Overall.** {judge.overall}", "",
          "| # | Contribution | Verdict | Closest prior work | Difference | Confidence |", "|---|---|---|---|---|---|"]
    for d in judge.deltas:
        c = byid.get(d.contribution_id)
        md.append(f"| {d.contribution_id} | {(c.statement if c else '')[:200]} | **{d.verdict}** | "
                  f"{d.closest_prior_work[:150]} | {d.difference[:250]} | {d.confidence} |")
    md += ["", "## Possibly missing citations", "", *[f"- {m}" for m in judge.missing_citations or ["none found"]],
           "", f"_Prior-art search: OpenAlex, cut-off {cutoff}; {sum(len(v) for v in candidates.values())} "
           "candidates retrieved._"]
    return {"contributions": [c.model_dump() for c in dec.contributions], "candidates": candidates,
            "judgement": judge.model_dump(), "similar_in_corpus": similar}, "\n".join(md)


# ================================================================== REVIEW
PERSONAS = {
    "methods": "a methods expert focused on technical soundness and novelty of the approach",
    "empirical": "an empirical-rigour reviewer focused on baselines, ablations, statistics and comparability",
    "theory": "a theory reviewer focused on assumptions, proofs and mathematical correctness",
    "clarity": "a clarity and reproducibility reviewer focused on writing, details, code and data availability",
}


class Weakness(BaseModel):
    text: str
    anchor: str = Field(description="section / equation / table this weakness refers to")
    severity: Literal["fatal", "major", "minor"]


class PersonaReview(BaseModel):
    summary: str
    strengths: list[str]
    weaknesses: list[Weakness]
    questions: list[str]
    score: float = Field(description="score on the venue's overall scale")


class MetaReview(BaseModel):
    summary: str
    consensus_strengths: list[str]
    ranked_weaknesses: list[Weakness]
    disagreements: list[str]
    score_changing_questions: list[str]
    recommendation: str
    venue_form_markdown: str = Field(description="the full review written in the venue's exact form")


class RebuttalItem(BaseModel):
    reviewer_point: str
    evidence: str
    draft_response: str


class Rebuttal(BaseModel):
    items: list[RebuttalItem]


def analyze_review(db: Session, ctx: ToolContext, p: Paper, opts: dict) -> tuple[dict, str]:
    llm = get_provider()
    venue = (opts.get("venue") or "neurips").lower()
    mode = opts.get("mode") or "review"
    form = read_skill(f"review-{venue}") if venue else ""
    reports = {k: (a.markdown[:6000] if (a := _latest(db, p.id, k)) else "not available")
               for k in ("math", "novelty", "repos")}
    claims = db.scalars(select(Claim).where(Claim.paper_id == p.id, Claim.verified.is_(True))).all()
    base = (f"VENUE FORM:\n{form}\n\nMODE: {mode}\n\nCLAIMS:\n" +
            "\n".join(f"- [{c.kind}] {c.text} (p.{c.page})" for c in claims) +
            f"\n\nMATH REPORT:\n{reports['math']}\n\nNOVELTY REPORT:\n{reports['novelty']}\n\nREPO STATUS:\n"
            f"{reports['repos']}\n\nPAPER:\n{_paper_ctx(db, p, 80_000)}")

    def persona(item):
        k, desc = item
        return k, llm.generate(base, system=f"You are {desc}. Review the paper for {venue.upper()}. Anchor every "
                               "weakness to a section, equation or table.", schema=PersonaReview, usage=ctx.usage)

    with ThreadPoolExecutor(max_workers=4) as ex:
        reviews = dict(ex.map(persona, PERSONAS.items()))
    meta: MetaReview = llm.generate(
        f"VENUE FORM:\n{form}\n\nPERSONA REVIEWS:\n" + json.dumps({k: v.model_dump() for k, v in reviews.items()})
        + "\n\nMerge duplicates, resolve disagreements, rank weaknesses by severity, list the questions most likely "
        "to change the score, and write the final review in the venue's exact form.",
        system="You are the area chair writing the meta-review.", schema=MetaReview, usage=ctx.usage)
    data = {"venue": venue, "mode": mode, "personas": {k: v.model_dump() for k, v in reviews.items()},
            "meta": meta.model_dump()}
    md = [f"# {venue.upper()} {'self-review' if mode == 'self-review' else 'review'} — {p.title}", "",
          meta.venue_form_markdown, "", "## Meta-review", "", meta.summary, "", f"**Recommendation:** "
          f"{meta.recommendation}", "", "### Ranked weaknesses", "",
          *[f"{i + 1}. **[{w.severity}]** {w.text} _(→ {w.anchor})_" for i, w in enumerate(meta.ranked_weaknesses)],
          "", "### Questions that could change the score", "", *[f"- {q}" for q in meta.score_changing_questions],
          "", "### Persona scores", "", *[f"- {k}: {v.score}" for k, v in reviews.items()]]
    if mode == "rebuttal":
        reb: Rebuttal = llm.generate(
            "Map each weakness/question to evidence in the paper and draft a concise, polite author response.\n\n"
            + json.dumps(meta.model_dump()) + "\n\nPAPER:\n" + _paper_ctx(db, p, 60_000), schema=Rebuttal,
            usage=ctx.usage)
        data["rebuttal"] = reb.model_dump()
        md += ["", "## Rebuttal draft", ""]
        for it in reb.items:
            md += [f"**Point:** {it.reviewer_point}", f"> Evidence: {it.evidence}", "", it.draft_response, ""]
    return data, "\n".join(md)


# ================================================================== REPOS
def repo_score(*, id_in_readme: bool, title_sim: float, owner_is_author: bool, stars: int, days_since_push: float | None
               ) -> float:
    """s = 0.45*1[id in README] + 0.25*sim(title, README) + 0.15*1[owner in authors] + 0.10*log10(1+stars)/4 + 0.05*recency"""
    recency = 0.0 if days_since_push is None else max(0.0, 1.0 - days_since_push / 730.0)
    return round(0.45 * float(id_in_readme) + 0.25 * title_sim + 0.15 * float(owner_is_author)
                 + 0.10 * min(math.log10(1 + max(stars, 0)) / 4, 1.0) + 0.05 * recency, 4)


class FileRole(BaseModel):
    path: str
    role: str = Field(description="entry point | config | data loader | model | loss | training | evaluation | other")
    implements: list[str] = Field(description="equation labels or components this file implements")
    rationale: str


class RepoMap(BaseModel):
    files: list[FileRole]
    how_to_run: str
    where_to_extend: str


def analyze_repos(db: Session, ctx: ToolContext, p: Paper, opts: dict) -> tuple[dict, str]:
    cands: dict[str, str] = {}
    for r in db.scalars(select(Repository).where(Repository.paper_id == p.id)).all():
        cands[r.url.lower().rstrip("/")] = "paper"
    if p.arxiv_id:
        for u in ext.hf_paper_repos(p.arxiv_id):
            cands.setdefault(u.lower().rstrip("/"), "huggingface")
    queries = [f'"{p.arxiv_id}" in:readme'] if p.arxiv_id else []
    if p.title:
        queries.append(f'"{p.title[:120]}" in:readme')
    for q in queries:
        try:
            for it in ext.github_search(q, limit=5):
                cands.setdefault(it["html_url"].lower(), "github_search")
        except Exception:  # noqa: BLE001
            pass
    authors = [a.lower() for a in (p.authors or [])]
    scored = []
    for url, source in list(cands.items())[:12]:
        m = ext.GITHUB_RE.search(url)
        if not m:
            continue
        owner, name = m.group(1), m.group(2).removesuffix(".git")
        info = ext.github_repo(owner, name)
        if not info:
            continue
        readme = ext.github_readme(owner, name)
        days = None
        if info.get("pushed_at"):
            days = (datetime.now(timezone.utc) - datetime.fromisoformat(info["pushed_at"].replace("Z", "+00:00"))).days
        owner_author = any(fuzz.partial_ratio(owner.lower(), a.replace(" ", "")) > 85 or
                           fuzz.partial_ratio((info.get("owner") or {}).get("login", "").lower(), a.split()[-1]) > 90
                           for a in authors if a)
        id_in = bool((p.arxiv_id and p.arxiv_id in readme) or (p.doi and p.doi.lower() in readme.lower()))
        sim = fuzz.partial_ratio(p.title.lower(), readme.lower()[:20000]) / 100 if p.title and readme else 0.0
        s = repo_score(id_in_readme=id_in, title_sim=sim, owner_is_author=owner_author,
                       stars=info.get("stargazers_count", 0), days_since_push=days)
        scored.append({"url": info["html_url"], "owner": owner, "name": name, "stars": info.get("stargazers_count", 0),
                       "license": (info.get("license") or {}).get("spdx_id"), "last_push": info.get("pushed_at"),
                       "open_issues": info.get("open_issues_count"), "default_branch": info.get("default_branch"),
                       "official": owner_author or source == "paper", "score": s, "source": source,
                       "signals": {"id_in_readme": id_in, "title_sim": round(sim, 2), "owner_is_author": owner_author}})
    scored.sort(key=lambda x: -x["score"])
    db.query(Repository).filter(Repository.paper_id == p.id).delete()
    for c in scored:
        db.add(Repository(workspace_id=p.workspace_id, paper_id=p.id, url=c["url"], stars=c["stars"],
                          license=c["license"], last_push=c["last_push"], official=c["official"], score=c["score"],
                          source=c["source"]))
    repo_map = None
    if scored:
        best = scored[0]
        tree = ext.github_tree(best["owner"], best["name"], best["default_branch"] or "main")
        eqs = db.scalars(select(Equation).where(Equation.paper_id == p.id)).all()
        code_like = [t for t in tree if t.endswith((".py", ".ipynb", ".yaml", ".yml", ".json", ".sh", ".cfg", ".toml",
                                                    ".cpp", ".cu", ".jl", ".m", ".r", ".R", "README.md"))][:1200]
        if code_like:
            repo_map = get_provider().generate(
                "Map the paper's equations and components to files of this repository using file paths only "
                "(names, directory layout). Mark uncertain matches in the rationale.\n\nEQUATIONS:\n"
                + json.dumps([{"label": e.label, "latex": e.latex[:200], "description": e.description} for e in eqs])[:12000]
                + f"\n\nPAPER TLDR: {p.tldr}\n\nFILE TREE:\n" + "\n".join(code_like),
                schema=RepoMap, model=get_settings().sg_model_fast, usage=ctx.usage)
            first = db.scalars(select(Repository).where(Repository.paper_id == p.id)).first()
            if first is not None:
                first.repo_map = repo_map.model_dump()
    md = [f"# Repositories — {p.title}", ""]
    if not scored:
        md.append("No candidate repositories found (paper links, Hugging Face paper page, GitHub search).")
    else:
        md += ["| Rank | Repository | Score | Stars | Official | Licence | Last push |", "|---|---|---|---|---|---|---|"]
        for i, c in enumerate(scored):
            md.append(f"| {i + 1} | [{c['owner']}/{c['name']}]({c['url']}) | {c['score']:.2f} | {c['stars']} | "
                      f"{'yes' if c['official'] else 'no'} | {c['license'] or '?'} | {(c['last_push'] or '')[:10]} |")
        if repo_map:
            md += ["", f"## Repo map — {scored[0]['owner']}/{scored[0]['name']}", "", "| File | Role | Implements | Why |",
                   "|---|---|---|---|"]
            for f in repo_map.files:
                md.append(f"| `{f.path}` | {f.role} | {', '.join(f.implements)} | {f.rationale[:150]} |")
            md += ["", f"**How to run.** {repo_map.how_to_run}", "", f"**Where to extend.** {repo_map.where_to_extend}"]
    md += ["", "_Score = 0.45·[arXiv/DOI in README] + 0.25·sim(title, README) + 0.15·[owner ∈ authors] + "
           "0.10·log10(1+stars)/4 + 0.05·recency. Cloned code is never executed._"]
    return {"candidates": scored, "repo_map": repo_map.model_dump() if repo_map else None}, "\n".join(md)


# ================================================================== LIT REVIEW (corpus)
class LitSection(BaseModel):
    heading: str
    body_markdown: str = Field(description="paragraphs; every factual sentence ends with [chunk:<id>]")


class LitReview(BaseModel):
    title: str
    taxonomy: list[str]
    sections: list[LitSection]
    contradictions: list[str]
    gaps: list[str]


def analyze_litreview(db: Session, ctx: ToolContext, p: Paper | None, opts: dict) -> tuple[dict, str]:
    topic = opts.get("topic") or "the corpus"
    ws = ctx.workspace_id
    g = G.build_graph(db, ws)
    comm = G.communities(g)
    groups: dict[int, list[str]] = {}
    for n, c in comm.items():
        if g.nodes[n].get("type") == "concept" and g.nodes[n].get("kind") in ("method", "model"):
            groups.setdefault(c, []).append(g.nodes[n]["label"])
    papers = db.scalars(select(Paper).where(Paper.workspace_id == ws, Paper.status == "ready")).all()
    results = db.scalars(select(Result).where(Result.workspace_id == ws)).all()
    limitations = db.scalars(select(Claim).where(Claim.workspace_id == ws, Claim.kind == "limitation")).all()
    chunks = []
    for q in [topic, f"{topic} methods", f"{topic} results benchmark", f"{topic} limitations future work"]:
        for h in search_chunks(db, ws, q, k=8):
            if h["chunk_id"] not in ctx.citations:
                ctx.citations[h["chunk_id"]] = {"paper_id": h["paper_id"], "paper_title": h["paper_title"],
                                                "section": h["section"], "page": h["page"], "quote": h["text"][:1200]}
                chunks.append(h)
    holes = G.structural_holes(db, ws)
    review: LitReview = get_provider().generate(
        f"{read_skill('related-work-style')}\n\nWrite a literature review on: {topic}.\n\nPAPERS:\n"
        + json.dumps([{"id": x.id, "title": x.title, "year": x.year, "tldr": x.tldr} for x in papers])[:20000]
        + f"\n\nMETHOD COMMUNITIES (taxonomy draft):\n{json.dumps(list(groups.values())[:15])}\n\nRESULTS:\n"
        + json.dumps([{"method": r.method, "dataset": r.dataset, "metric": r.metric, "value": r.value,
                       "setting": r.setting} for r in results][:150])
        + "\n\nSTATED LIMITATIONS:\n" + "\n".join(f"- {c.text}" for c in limitations[:40])
        + f"\n\nUNCOVERED METHOD x DATASET CELLS:\n{json.dumps(holes)}\n\nEVIDENCE CHUNKS (cite as [chunk:<id>]):\n"
        + "\n\n".join(f"[chunk:{h['chunk_id']}] ({h['paper_title']}, {h['section']}, p.{h['page']})\n{h['text'][:1500]}"
                      for h in chunks)[:90000],
        schema=LitReview, usage=ctx.usage)
    body = "\n\n".join(f"## {s.heading}\n\n{s.body_markdown}" for s in review.sections)
    body, cites = finalize_citations(ctx, body)
    body, check = cite_check(ctx, body, cites)
    # results matrix
    datasets = sorted({r.dataset for r in results})[:8]
    methods = sorted({r.method for r in results})[:25]
    table = ["| Method | " + " | ".join(datasets) + " |", "|---|" + "---|" * len(datasets)]
    for m in methods:
        row = [next((f"{r.value} ({r.metric})" for r in results if r.method == m and r.dataset == d), "") for d in datasets]
        if any(row):
            table.append(f"| {m} | " + " | ".join(row) + " |")
    refs = [f"- [{c['marker']}] {c['paper_title']} — {c['section']}, p.{c['page']}"
            + ("" if c.get("supported", True) else " ⚠ unsupported") for c in cites]
    md = [f"# {review.title}", "", "**Taxonomy:** " + "; ".join(review.taxonomy), "", body, "",
          "## Results matrix", "", *(table if len(table) > 2 else ["No comparable results extracted."]), "",
          "## Agreements and contradictions", "", *[f"- {x}" for x in review.contradictions or ["none found"]], "",
          "## Gaps", "", *[f"- {x}" for x in review.gaps], "", "## References", "", *refs, "",
          f"_Citation check: {check.get('checked', 0)} checked, {check.get('unsupported', 0)} flagged._"]
    return {"review": review.model_dump(), "citations": cites, "cite_check": check, "holes": holes}, "\n".join(md)


# ================================================================== BUILD-ON
class Experiment(BaseModel):
    title: str
    hypothesis: str
    files_to_change: list[str]
    baselines: list[str]
    datasets: list[str]
    metrics: list[str]
    compute_estimate: str
    main_risk: str


class BuildPlan(BaseModel):
    gaps: list[str]
    experiments: list[Experiment]


def analyze_buildon(db: Session, ctx: ToolContext, p: Paper, opts: dict) -> tuple[dict, str]:
    lims = db.scalars(select(Claim).where(Claim.paper_id == p.id, Claim.kind == "limitation")).all()
    repos = _latest(db, p.id, "repos")
    lit = db.scalars(select(Analysis).where(Analysis.workspace_id == p.workspace_id, Analysis.kind == "litreview",
                                            Analysis.status == "done").order_by(Analysis.created_at.desc())).first()
    plan: BuildPlan = get_provider().generate(
        "Propose 3-5 concrete follow-up experiments building on this paper.\n\nLIMITATIONS:\n"
        + "\n".join(f"- {c.text}" for c in lims) + "\n\nLIT-REVIEW GAPS:\n"
        + (json.dumps((lit.data or {}).get("review", {}).get("gaps", [])) if lit else "n/a")
        + f"\n\nREPO MAP:\n{repos.markdown[:6000] if repos else 'n/a (run repos analysis for file-level plans)'}"
        + f"\n\nPAPER:\n{_paper_ctx(db, p, 60_000)}", schema=BuildPlan, usage=ctx.usage)
    md = [f"# Build-on plan — {p.title}", "", "## Gaps", "", *[f"- {x}" for x in plan.gaps], ""]
    for i, e in enumerate(plan.experiments, 1):
        md += [f"## {i}. {e.title}", "", f"**Hypothesis.** {e.hypothesis}", "",
               f"- **Files to change:** {', '.join(f'`{f}`' for f in e.files_to_change) or 'n/a'}",
               f"- **Baselines:** {', '.join(e.baselines)}", f"- **Datasets:** {', '.join(e.datasets)}",
               f"- **Metrics:** {', '.join(e.metrics)}", f"- **Compute:** {e.compute_estimate}",
               f"- **Main risk:** {e.main_risk}", ""]
    return plan.model_dump(), "\n".join(md)


ANALYZERS = {
    "math": analyze_math,
    "novelty": analyze_novelty,
    "review": analyze_review,
    "repos": analyze_repos,
    "litreview": analyze_litreview,
    "buildon": analyze_buildon,
}
