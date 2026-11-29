"""REST API (FastAPI). Same tool registry and agents as the CLI / MCP interfaces."""

from __future__ import annotations

import json
import logging
import queue
import threading
import time
import uuid
from collections import defaultdict, deque
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, File, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response, StreamingResponse
from pydantic import BaseModel, EmailStr
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from . import graph as G
from .auth import (
    Principal,
    current_principal,
    get_db,
    hash_password,
    is_platform_admin,
    make_token,
    new_api_key,
    require,
    verify_password,
)
from .config import get_settings
from .db import (
    Analysis,
    ApiKey,
    AuditLog,
    Claim,
    Concept,
    Equation,
    Job,
    Membership,
    Org,
    Paper,
    PaperConcept,
    Repository,
    Result,
    User,
    Workspace,
    init_db,
)
from .governance import router as governance_router
from .harness import tools as _tools  # noqa: F401  (registers tools)
from .harness.core import REGISTRY, cite_check, finalize_citations, new_context, run_agent
from .jobs import drain, enqueue_analysis, enqueue_ingest, start_workers


class JsonFormatter(logging.Formatter):
    def format(self, r: logging.LogRecord) -> str:
        return json.dumps({"ts": self.formatTime(r), "level": r.levelname, "logger": r.name, "msg": r.getMessage(),
                           **({"exc": self.formatException(r.exc_info)} if r.exc_info else {})})


_h = logging.StreamHandler()
_h.setFormatter(JsonFormatter())
logging.basicConfig(level=logging.INFO, handlers=[_h], force=True)
log = logging.getLogger("scholargraph.api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    s = get_settings()
    init_db()
    stop = start_workers(s.workers) if s.run_worker else None
    yield
    if stop:
        stop.set()


app = FastAPI(title="ScholarGraph API", version="0.1.0", lifespan=lifespan,
              description="Deep research harness: papers → cited typed graph → specialist agents.")
app.include_router(governance_router)
_origins = [o.strip() for o in get_settings().cors_origins.split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=_origins or ["*"], allow_credentials=False,
                   allow_methods=["*"], allow_headers=["*"])

# ---------------------------------------------------------------- rate limiting (per principal, in-process)
_hits: dict[str, deque] = defaultdict(deque)
_RL = {"ask": (20, 60), "ingest": (60, 60), "analysis": (30, 60), "auth": (20, 60)}


def rate_limit(bucket: str, key: str) -> None:
    n, window = _RL[bucket]
    q = _hits[f"{bucket}:{key}"]
    t = time.time()
    while q and q[0] < t - window:
        q.popleft()
    if len(q) >= n:
        raise HTTPException(429, f"rate limit exceeded for {bucket}; try again shortly")
    q.append(t)


@app.middleware("http")
async def request_id(request: Request, call_next):
    rid = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
    t = time.time()
    resp = await call_next(request)
    resp.headers["x-request-id"] = rid
    if request.url.path not in ("/healthz",):
        log.info(f"{request.method} {request.url.path} {resp.status_code} {int((time.time() - t) * 1000)}ms rid={rid}")
    return resp


def audit(db: Session, principal: Principal | None, action: str, ws: Workspace | None = None, target: str = ""):
    db.add(AuditLog(org_id=ws.org_id if ws else None, workspace_id=ws.id if ws else None,
                    user_id=principal.user.id if principal else None, action=action, target=target[:300]))


# ---------------------------------------------------------------- health
@app.get("/")
def root():
    return {"name": "ScholarGraph API", "version": "0.1.0", "docs": "/docs", "health": "/healthz"}


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


@app.get("/readyz")
def readyz(db: Session = Depends(get_db)):
    db.execute(text("SELECT 1"))
    return {"status": "ready", "llm_configured": bool(get_settings().gemini_api_key)}


# ---------------------------------------------------------------- auth / tenancy
class SignupIn(BaseModel):
    email: EmailStr
    password: str
    name: str = ""
    org_name: str = ""


class LoginIn(BaseModel):
    email: EmailStr
    password: str


@app.post("/auth/signup")
def signup(body: SignupIn, request: Request, db: Session = Depends(get_db)):
    rate_limit("auth", request.client.host if request.client else "?")
    if len(body.password) < 8:
        raise HTTPException(400, "password must be at least 8 characters")
    email = body.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "email already registered")
    u = User(email=email, name=body.name, password_hash=hash_password(body.password))
    org = Org(name=body.org_name or f"{body.name or email.split('@')[0]}'s org")
    db.add_all([u, org])
    db.flush()
    db.add(Membership(user_id=u.id, org_id=org.id, role="owner"))
    ws = Workspace(org_id=org.id, name="My research")
    db.add(ws)
    audit(db, Principal(u), "signup", ws)
    db.commit()
    return {"access_token": make_token(u.id), "token_type": "bearer"}


@app.post("/auth/login")
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    rate_limit("auth", request.client.host if request.client else "?")
    u = db.scalar(select(User).where(User.email == body.email.lower()))
    if not u or not verify_password(body.password, u.password_hash):
        raise HTTPException(401, "invalid email or password")
    from .db import now as _now

    u.last_login_at = _now()
    audit(db, Principal(u), "auth.login")
    db.commit()
    return {"access_token": make_token(u.id), "token_type": "bearer"}


def _user_workspaces(db: Session, p: Principal):
    q = (select(Workspace, Membership.role).join(Membership, Membership.org_id == Workspace.org_id)
         .where(Membership.user_id == p.user.id).order_by(Workspace.created_at))
    rows = db.execute(q).all()
    if p.api_key_workspace:
        rows = [r for r in rows if r[0].id == p.api_key_workspace]
    return rows


@app.get("/me")
def me(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    orgs = db.execute(select(Org, Membership.role).join(Membership, Membership.org_id == Org.id)
                      .where(Membership.user_id == p.user.id)).all()
    return {"user": {"id": p.user.id, "email": p.user.email, "name": p.user.name,
                     "is_admin": is_platform_admin(p.user)},
            "orgs": [{"id": o.id, "name": o.name, "role": r} for o, r in orgs],
            "workspaces": [{"id": w.id, "name": w.name, "org_id": w.org_id, "role": r}
                           for w, r in _user_workspaces(db, p)]}


@app.get("/workspaces")
def list_workspaces(p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    out = []
    for w, r in _user_workspaces(db, p):
        n = db.scalar(select(func.count()).select_from(Paper).where(Paper.workspace_id == w.id))
        out.append({"id": w.id, "name": w.name, "org_id": w.org_id, "role": r, "paper_count": n})
    return out


class WorkspaceIn(BaseModel):
    name: str
    org_id: str | None = None
    research_md: str | None = None


@app.post("/workspaces")
def create_workspace(body: WorkspaceIn, p: Principal = Depends(current_principal), db: Session = Depends(get_db)):
    ms = db.scalars(select(Membership).where(Membership.user_id == p.user.id)).all()
    m = next((x for x in ms if x.org_id == body.org_id), None) if body.org_id else (ms[0] if ms else None)
    if not m or m.role not in ("owner", "admin", "editor"):
        raise HTTPException(403, "not allowed to create workspaces in this org")
    ws = Workspace(org_id=m.org_id, name=body.name, research_md=body.research_md or "")
    db.add(ws)
    audit(db, p, "workspace.create", ws, body.name)
    db.commit()
    return {"id": ws.id, "name": ws.name, "org_id": ws.org_id}


@app.get("/workspaces/{workspace_id}")
def get_workspace(ctx=Depends(require("viewer"))):
    ws, _ = ctx
    return {"id": ws.id, "name": ws.name, "org_id": ws.org_id, "research_md": ws.research_md}


@app.patch("/workspaces/{workspace_id}")
def update_workspace(body: WorkspaceIn, ctx=Depends(require("editor")), db: Session = Depends(get_db)):
    ws, p = ctx
    ws = db.get(Workspace, ws.id)
    ws.name = body.name or ws.name
    if body.research_md is not None:
        ws.research_md = body.research_md
    audit(db, p, "workspace.update", ws)
    db.commit()
    return {"id": ws.id, "name": ws.name, "research_md": ws.research_md}


class MemberIn(BaseModel):
    email: EmailStr
    role: str = "editor"


@app.post("/workspaces/{workspace_id}/members")
def add_member(body: MemberIn, ctx=Depends(require("admin")), db: Session = Depends(get_db)):
    ws, p = ctx
    if body.role not in ("viewer", "editor", "admin"):
        raise HTTPException(400, "invalid role")
    u = db.scalar(select(User).where(User.email == body.email.lower()))
    if not u:
        raise HTTPException(404, "user must sign up first")
    db.merge(Membership(user_id=u.id, org_id=ws.org_id, role=body.role))
    audit(db, p, "member.add", ws, f"{body.email}:{body.role}")
    db.commit()
    return {"ok": True}


class KeyIn(BaseModel):
    name: str


@app.get("/workspaces/{workspace_id}/api-keys")
def list_keys(ctx=Depends(require("editor")), db: Session = Depends(get_db)):
    ws, _ = ctx
    ks = db.scalars(select(ApiKey).where(ApiKey.workspace_id == ws.id, ApiKey.revoked.is_(False))).all()
    return [{"id": k.id, "name": k.name, "prefix": k.prefix, "created_at": k.created_at} for k in ks]


@app.post("/workspaces/{workspace_id}/api-keys")
def create_key(body: KeyIn, ctx=Depends(require("editor")), db: Session = Depends(get_db)):
    ws, p = ctx
    if p.api_key_workspace:
        raise HTTPException(403, "API keys cannot mint API keys")
    raw, prefix, h = new_api_key()
    k = ApiKey(workspace_id=ws.id, user_id=p.user.id, name=body.name, prefix=prefix, key_hash=h)
    db.add(k)
    audit(db, p, "apikey.create", ws, body.name)
    db.commit()
    return {"id": k.id, "name": k.name, "key": raw}


@app.delete("/workspaces/{workspace_id}/api-keys/{key_id}")
def revoke_key(key_id: str, ctx=Depends(require("editor")), db: Session = Depends(get_db)):
    ws, p = ctx
    k = db.get(ApiKey, key_id)
    if not k or k.workspace_id != ws.id:
        raise HTTPException(404, "not found")
    k.revoked = True
    audit(db, p, "apikey.revoke", ws, key_id)
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- papers
def _paper_summary(p: Paper, progress: str | None = None) -> dict:
    return {"id": p.id, "title": p.title or p.source, "authors": p.authors or [], "year": p.year, "venue": p.venue,
            "arxiv_id": p.arxiv_id, "doi": p.doi, "source": p.source, "status": p.status, "tldr": p.tldr,
            "error": p.error, "progress": progress, "created_at": p.created_at}


def _progress_map(db: Session, workspace_id: str) -> dict[str, str]:
    rows = db.execute(select(Job.paper_id, Job.progress).where(
        Job.workspace_id == workspace_id, Job.kind == "ingest", Job.status == "running")).all()
    return {pid: prog for pid, prog in rows if pid}


@app.get("/workspaces/{workspace_id}/papers")
def list_papers(ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    ps = db.scalars(select(Paper).where(Paper.workspace_id == ws.id).order_by(Paper.created_at.desc())).all()
    prog = _progress_map(db, ws.id)

    def count_by(model, *where):
        return dict(db.execute(select(model.paper_id, func.count()).where(model.workspace_id == ws.id, *where)
                               .group_by(model.paper_id)).all())

    claims, verified = count_by(Claim), count_by(Claim, Claim.verified.is_(True))
    eqs, res, ans = count_by(Equation), count_by(Result), count_by(Analysis)
    out = []
    for p in ps:
        d = _paper_summary(p, prog.get(p.id))
        d["counts"] = {"claims": claims.get(p.id, 0), "verified_claims": verified.get(p.id, 0),
                       "equations": eqs.get(p.id, 0), "results": res.get(p.id, 0), "analyses": ans.get(p.id, 0)}
        out.append(d)
    return out


@app.get("/workspaces/{workspace_id}/stats")
def workspace_stats(ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx

    def n(model, *where):
        return db.scalar(select(func.count()).select_from(model).where(model.workspace_id == ws.id, *where)) or 0

    return {"papers": n(Paper), "ready": n(Paper, Paper.status == "ready"), "failed": n(Paper, Paper.status == "failed"),
            "processing": n(Paper, Paper.status.in_(["queued", "processing"])), "concepts": n(Concept),
            "claims": n(Claim), "verified_claims": n(Claim, Claim.verified.is_(True)), "equations": n(Equation),
            "results": n(Result), "repositories": n(Repository), "analyses": n(Analysis)}


class SourceIn(BaseModel):
    source: str


@app.post("/workspaces/{workspace_id}/papers")
def add_paper(body: SourceIn, ctx=Depends(require("editor")), db: Session = Depends(get_db)):
    ws, p = ctx
    rate_limit("ingest", p.user.id)
    if not body.source.strip():
        raise HTTPException(400, "source required")
    pid, jid = enqueue_ingest(db, ws.id, body.source.strip())
    audit(db, p, "paper.add", ws, body.source)
    db.commit()
    return {"paper_id": pid, "job_id": jid}


@app.post("/workspaces/{workspace_id}/papers/upload")
async def upload_paper(file: UploadFile = File(...), ctx=Depends(require("editor")), db: Session = Depends(get_db)):
    ws, p = ctx
    rate_limit("ingest", p.user.id)
    data = await file.read()
    if len(data) > get_settings().max_pdf_mb * 1024 * 1024:
        raise HTTPException(413, "PDF too large")
    if data[:4] != b"%PDF":
        raise HTTPException(400, "file is not a PDF")
    pid, jid = enqueue_ingest(db, ws.id, "", pdf=data, filename=file.filename or "upload.pdf")
    audit(db, p, "paper.upload", ws, file.filename or "")
    db.commit()
    return {"paper_id": pid, "job_id": jid}


@app.get("/workspaces/{workspace_id}/papers/{paper_id}")
def get_paper(paper_id: str, ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    p = db.get(Paper, paper_id)
    if not p or p.workspace_id != ws.id:
        raise HTTPException(404, "paper not found")
    concepts = db.execute(select(Concept, PaperConcept.role).join(PaperConcept, PaperConcept.concept_id == Concept.id)
                          .where(PaperConcept.paper_id == p.id)).all()
    return {
        **_paper_summary(p), "abstract": p.abstract, "problem_statement": p.problem_statement, "url": p.url,
        "claims": [{"id": c.id, "kind": c.kind, "text": c.text, "section": c.section, "page": c.page, "quote": c.quote,
                    "confidence": c.confidence, "verified": c.verified}
                   for c in db.scalars(select(Claim).where(Claim.paper_id == p.id))],
        "equations": [{"id": e.id, "label": e.label, "latex": e.latex, "role": e.role, "section": e.section,
                       "page": e.page, "description": e.description, "symbols": e.symbols, "depends_on": e.depends_on}
                      for e in db.scalars(select(Equation).where(Equation.paper_id == p.id))],
        "results": [{"id": r.id, "method": r.method, "dataset": r.dataset, "metric": r.metric, "value": r.value,
                     "setting": r.setting, "is_proposed": r.is_proposed, "quote": r.quote, "verified": r.verified}
                    for r in db.scalars(select(Result).where(Result.paper_id == p.id))],
        "concepts": [{"id": c.id, "kind": c.kind, "name": c.canonical_name, "role": role} for c, role in concepts],
        "repositories": [{"id": r.id, "url": r.url, "stars": r.stars, "score": r.score, "official": r.official,
                          "license": r.license, "source": r.source, "repo_map": r.repo_map}
                         for r in db.scalars(select(Repository).where(Repository.paper_id == p.id)
                                             .order_by(Repository.score.desc()))],
        "analyses": [{"id": a.id, "kind": a.kind, "status": a.status, "created_at": a.created_at}
                     for a in db.scalars(select(Analysis).where(Analysis.paper_id == p.id)
                                         .order_by(Analysis.created_at.desc()))],
    }


@app.delete("/workspaces/{workspace_id}/papers/{paper_id}")
def delete_paper(paper_id: str, ctx=Depends(require("editor")), db: Session = Depends(get_db)):
    ws, pr = ctx
    p = db.get(Paper, paper_id)
    if not p or p.workspace_id != ws.id:
        raise HTTPException(404, "paper not found")
    db.execute(delete(Job).where(Job.paper_id == p.id))
    db.delete(p)
    audit(db, pr, "paper.delete", ws, paper_id)
    db.commit()
    G.invalidate(ws.id)
    return {"ok": True}


def _requeue_paper(db: Session, p: Paper) -> Job:
    db.execute(delete(Job).where(Job.paper_id == p.id, Job.kind == "ingest", Job.status.in_(["queued", "failed"])))
    p.status, p.error = "queued", None
    j = Job(workspace_id=p.workspace_id, kind="ingest", payload={"paper_id": p.id}, paper_id=p.id)
    db.add(j)
    return j


@app.post("/workspaces/{workspace_id}/papers/retry-failed")
def retry_failed_papers(ctx=Depends(require("editor")), db: Session = Depends(get_db)):
    ws, pr = ctx
    failed = db.scalars(select(Paper).where(Paper.workspace_id == ws.id, Paper.status == "failed")).all()
    for p in failed:
        _requeue_paper(db, p)
    audit(db, pr, "paper.retry_failed", ws, str(len(failed)))
    db.commit()
    return {"retried": len(failed)}


@app.post("/workspaces/{workspace_id}/papers/{paper_id}/retry")
@app.post("/workspaces/{workspace_id}/papers/{paper_id}/reingest")
def retry_paper(paper_id: str, ctx=Depends(require("editor")), db: Session = Depends(get_db)):
    ws, pr = ctx
    p = db.get(Paper, paper_id)
    if not p or p.workspace_id != ws.id:
        raise HTTPException(404, "paper not found")
    if p.status in ("queued", "processing"):
        raise HTTPException(409, "paper is already being processed")
    j = _requeue_paper(db, p)
    audit(db, pr, "paper.retry", ws, paper_id)
    db.commit()
    return {"paper_id": p.id, "job_id": j.id}


def _paper_or_404(db: Session, ws: Workspace, paper_id: str) -> Paper:
    p = db.get(Paper, paper_id)
    if not p or p.workspace_id != ws.id:
        raise HTTPException(404, "paper not found")
    return p


def _safe_name(s: str) -> str:
    return "".join(ch if ch.isalnum() or ch in " -_" else "_" for ch in (s or "paper"))[:80].strip() or "paper"


@app.get("/workspaces/{workspace_id}/papers/{paper_id}/pdf")
def paper_pdf(paper_id: str, annotated: bool = False, ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    from .annotate import annotated_pdf
    from .db import Annotation

    ws, p_ = ctx
    p = _paper_or_404(db, ws, paper_id)
    pdf = db.scalar(select(Paper.pdf).where(Paper.id == p.id))
    if not pdf:
        raise HTTPException(404, "no PDF stored for this paper")
    name = _safe_name(p.title)
    if annotated:
        anns = db.scalars(select(Annotation).where(Annotation.paper_id == p.id)).all()
        pdf = annotated_pdf(pdf, anns, p.title)
        name += " (annotated)"
        audit(db, p_, "paper.download_annotated", ws, p.id)
        db.commit()
    return Response(pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{name}.pdf"',
                             "Cache-Control": "private, max-age=300"})


@app.get("/workspaces/{workspace_id}/papers/{paper_id}/annotations")
def paper_annotations(paper_id: str, refresh: bool = False, ctx=Depends(require("viewer")),
                      db: Session = Depends(get_db)):
    from .annotate import build_annotations, page_sizes
    from .db import Annotation

    ws, _ = ctx
    p = _paper_or_404(db, ws, paper_id)
    pdf = db.scalar(select(Paper.pdf).where(Paper.id == p.id))
    if not pdf:
        return {"has_pdf": False, "pages": [], "items": []}
    q = select(Annotation).where(Annotation.paper_id == p.id).order_by(Annotation.page)
    anns = db.scalars(q).all()
    if (refresh or not anns) and p.status == "ready":
        build_annotations(db, p)
        db.commit()
        anns = db.scalars(q).all()
    return {"has_pdf": True, "pages": page_sizes(pdf),
            "items": [{"id": a.id, "kind": a.kind, "ref_id": a.ref_id, "page": a.page, "rects": a.rects,
                       "label": a.label, "text": a.text, "explanation": a.explanation} for a in anns]}


# ---------------------------------------------------------------- corpus explorers
def _titles(db: Session, ws_id: str) -> dict[str, tuple[str, int | None]]:
    return {pid: (t or "", y) for pid, t, y in db.execute(
        select(Paper.id, Paper.title, Paper.year).where(Paper.workspace_id == ws_id)).all()}


@app.get("/workspaces/{workspace_id}/claims")
def corpus_claims(kind: str | None = None, verified: bool | None = None, ctx=Depends(require("viewer")),
                  db: Session = Depends(get_db)):
    ws, _ = ctx
    q = select(Claim).where(Claim.workspace_id == ws.id)
    if kind:
        q = q.where(Claim.kind == kind)
    if verified is not None:
        q = q.where(Claim.verified.is_(verified))
    t = _titles(db, ws.id)
    return [{"id": c.id, "paper_id": c.paper_id, "paper_title": t.get(c.paper_id, ("", None))[0],
             "year": t.get(c.paper_id, ("", None))[1], "kind": c.kind, "text": c.text, "quote": c.quote,
             "section": c.section, "page": c.page, "verified": c.verified}
            for c in db.scalars(q.limit(2000)).all()]


@app.get("/workspaces/{workspace_id}/equations")
def corpus_equations(ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    t = _titles(db, ws.id)
    return [{"id": e.id, "paper_id": e.paper_id, "paper_title": t.get(e.paper_id, ("", None))[0], "label": e.label,
             "latex": e.latex, "role": e.role, "page": e.page, "description": e.description,
             "symbols": e.symbols, "depends_on": e.depends_on}
            for e in db.scalars(select(Equation).where(Equation.workspace_id == ws.id).limit(2000)).all()]


@app.get("/workspaces/{workspace_id}/results")
def corpus_results(ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    t = _titles(db, ws.id)
    return [{"id": r.id, "paper_id": r.paper_id, "paper_title": t.get(r.paper_id, ("", None))[0],
             "year": t.get(r.paper_id, ("", None))[1], "method": r.method, "dataset": r.dataset, "metric": r.metric,
             "value": r.value, "setting": r.setting, "is_proposed": r.is_proposed, "verified": r.verified}
            for r in db.scalars(select(Result).where(Result.workspace_id == ws.id).limit(5000)).all()]


@app.get("/workspaces/{workspace_id}/concepts")
def corpus_concepts(ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    t = _titles(db, ws.id)
    links: dict[str, list] = {}
    for pc in db.scalars(select(PaperConcept).where(PaperConcept.workspace_id == ws.id)).all():
        links.setdefault(pc.concept_id, []).append({"paper_id": pc.paper_id, "role": pc.role,
                                                    "paper_title": t.get(pc.paper_id, ("", None))[0]})
    for r in db.scalars(select(Result).where(Result.workspace_id == ws.id)).all():
        for cid in (r.method_concept_id, r.dataset_concept_id, r.metric_concept_id):
            if cid and not any(x["paper_id"] == r.paper_id for x in links.get(cid, [])):
                links.setdefault(cid, []).append({"paper_id": r.paper_id, "role": "reports",
                                                  "paper_title": t.get(r.paper_id, ("", None))[0]})
    return [{"id": c.id, "kind": c.kind, "name": c.canonical_name, "description": c.description,
             "certified": c.certified, "papers": links.get(c.id, [])}
            for c in db.scalars(select(Concept).where(Concept.workspace_id == ws.id).limit(5000)).all()]


@app.get("/workspaces/{workspace_id}/jobs")
def list_jobs(ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    js = db.scalars(select(Job).where(Job.workspace_id == ws.id).order_by(Job.created_at.desc()).limit(100)).all()
    return [{"id": j.id, "kind": j.kind, "status": j.status, "error": ((j.error or "").splitlines() or [""])[0][:500] or None,
             "progress": j.progress, "paper_id": j.paper_id, "attempts": j.attempts, "created_at": j.created_at}
            for j in js]


@app.post("/workspaces/{workspace_id}/jobs/drain")
def drain_workspace(ctx=Depends(require("viewer"))):
    ws, _ = ctx
    return {"processed": drain(ws.id)}


@app.post("/jobs/drain")
def drain_all(x_cron_secret: str | None = Header(None)):
    secret = get_settings().cron_secret
    if not secret or x_cron_secret != secret:
        raise HTTPException(403, "forbidden")
    return {"processed": drain(None)}


# ---------------------------------------------------------------- graph
@app.get("/workspaces/{workspace_id}/graph")
def get_graph(types: str | None = None, ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    g = G.build_graph(db, ws.id)
    return G.to_cytoscape(g, set(types.split(",")) if types else None)


@app.get("/workspaces/{workspace_id}/graph/path")
def graph_path(src: str, dst: str, ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    g = G.build_graph(db, ws.id)
    a, b = G.find_node(g, src), G.find_node(g, dst)
    return {"path": G.shortest_path(g, a, b) if a and b else []}


@app.get("/workspaces/{workspace_id}/graph/neighbourhood")
def graph_nbh(node: str, depth: int = 1, ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    g = G.build_graph(db, ws.id)
    n = G.find_node(g, node)
    return G.neighbourhood(g, n, depth=min(depth, 3)) if n else {"error": "not found"}


@app.get("/workspaces/{workspace_id}/graph/export")
def graph_export(format: str = "graphml", ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    g = G.build_graph(db, ws.id)
    if format == "jsonld":
        return Response(json.dumps(G.to_jsonld(g), indent=1), media_type="application/ld+json",
                        headers={"Content-Disposition": 'attachment; filename="scholargraph.jsonld"'})
    return Response(G.to_graphml(g), media_type="application/xml",
                    headers={"Content-Disposition": 'attachment; filename="scholargraph.graphml"'})


# ---------------------------------------------------------------- ask (lead agent, SSE)
class AskIn(BaseModel):
    question: str
    paper_id: str | None = None
    agent: str = "lead"
    mode: str = "auto"


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


@app.post("/workspaces/{workspace_id}/ask")
def ask(body: AskIn, ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, p = ctx
    rate_limit("ask", p.user.id)
    audit(db, p, "agent.ask", ws, body.question)
    db.commit()
    q: queue.Queue = queue.Queue()
    mode = "readonly" if body.mode == "readonly" else body.mode
    tctx = new_context(ws.id, p.user.id, emit=lambda t, d: q.put((t, d)), mode=mode)
    task = body.question + (f"\n\n(Scope: focus on paper_id={body.paper_id}; pass it to search_chunks.)"
                            if body.paper_id else "")

    def work():
        try:
            answer = run_agent(tctx, body.agent, task, memory=ws.research_md)
            text_, cites = finalize_citations(tctx, answer)
            q.put(("step", {"type": "status", "name": "cite_check", "summary": "verifying citations"}))
            text_, check = cite_check(tctx, text_, cites)
            tctx.log_event("answer", {"citations": len(cites), "cite_check": check})
            tctx.log_event("usage", vars(tctx.usage))
            q.put(("answer", {"text": text_, "citations": cites, "cite_check": check, "session_id": tctx.session_id,
                              "usage": vars(tctx.usage)}))
        except Exception as e:  # noqa: BLE001
            log.exception("ask failed")
            tctx.log_event("error", {"message": f"{type(e).__name__}: {e}"})
            tctx.log_event("usage", vars(tctx.usage))
            q.put(("error", {"message": f"{type(e).__name__}: {e}"}))
        finally:
            q.put(("done", {}))

    threading.Thread(target=work, daemon=True).start()

    def stream():
        yield _sse("step", {"type": "status", "name": body.agent, "summary": "planning", "session_id": tctx.session_id})
        while True:
            try:
                t, d = q.get(timeout=15)
            except queue.Empty:
                yield ": keep-alive\n\n"
                continue
            yield _sse(t, d)
            if t == "done":
                break

    return StreamingResponse(stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ---------------------------------------------------------------- analyses
class AnalysisIn(BaseModel):
    kind: str
    paper_id: str | None = None
    options: dict = {}


@app.post("/workspaces/{workspace_id}/analyses")
def create_analysis(body: AnalysisIn, ctx=Depends(require("editor")), db: Session = Depends(get_db)):
    ws, p = ctx
    rate_limit("analysis", p.user.id)
    if body.paper_id:
        pp = db.get(Paper, body.paper_id)
        if not pp or pp.workspace_id != ws.id:
            raise HTTPException(404, "paper not found")
    try:
        opts = {k: v for k, v in (body.options or {}).items() if not str(k).startswith("_")}
        aid, jid = enqueue_analysis(db, ws.id, body.kind, body.paper_id, {**opts, "_user_id": p.user.id})
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    audit(db, p, f"analysis.{body.kind}", ws, body.paper_id or (body.options or {}).get("topic", ""))
    db.commit()
    return {"analysis_id": aid, "job_id": jid}


def _public(opts: dict | None) -> dict:
    return {k: v for k, v in (opts or {}).items() if not str(k).startswith("_")}


@app.get("/workspaces/{workspace_id}/analyses")
def list_analyses(ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    rows = db.execute(select(Analysis, Paper.title).outerjoin(Paper, Paper.id == Analysis.paper_id)
                      .where(Analysis.workspace_id == ws.id).order_by(Analysis.created_at.desc()).limit(200)).all()
    return [{"id": a.id, "kind": a.kind, "paper_id": a.paper_id, "paper_title": t or (a.options or {}).get("topic"),
             "status": a.status, "error": a.error, "options": _public(a.options), "created_at": a.created_at} for a, t in rows]


@app.get("/workspaces/{workspace_id}/analyses/{analysis_id}")
def get_analysis(analysis_id: str, ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    a = db.get(Analysis, analysis_id)
    if not a or a.workspace_id != ws.id:
        raise HTTPException(404, "analysis not found")
    return {"id": a.id, "kind": a.kind, "paper_id": a.paper_id, "status": a.status, "markdown": a.markdown,
            "data": a.data, "options": _public(a.options), "created_at": a.created_at, "session_id": a.session_id,
            "error": a.error}


@app.post("/workspaces/{workspace_id}/analyses/{analysis_id}/retry")
def retry_analysis(analysis_id: str, ctx=Depends(require("editor")), db: Session = Depends(get_db)):
    ws, pr = ctx
    a = db.get(Analysis, analysis_id)
    if not a or a.workspace_id != ws.id:
        raise HTTPException(404, "analysis not found")
    if a.status in ("queued", "running"):
        raise HTTPException(409, "analysis is already running")
    a.status, a.error = "queued", None
    j = Job(workspace_id=ws.id, kind="analysis", payload={"analysis_id": a.id}, paper_id=a.paper_id)
    db.add(j)
    audit(db, pr, "analysis.retry", ws, analysis_id)
    db.commit()
    return {"analysis_id": a.id, "job_id": j.id}


@app.get("/workspaces/{workspace_id}/sessions/{session_id}")
def get_session(session_id: str, ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    from .governance import session_timeline

    ws, _ = ctx
    return session_timeline(db, session_id, ws.id)


@app.get("/tools")
def list_tools():
    return [t.schema() for t in REGISTRY.tools.values()]


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    log.exception("unhandled error on %s", request.url.path)
    return JSONResponse({"detail": "internal error"}, status_code=500)
