"""Governance: agent activity (session audit trail), user-action audit log, and the platform admin console."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from .auth import Principal, get_db, is_platform_admin, require, require_admin
from .db import (
    Analysis,
    AuditLog,
    Claim,
    Concept,
    Equation,
    Job,
    Membership,
    Org,
    Paper,
    Repository,
    Result,
    SessionEvent,
    User,
    Workspace,
)

router = APIRouter()


# ---------------------------------------------------------------- agent sessions
def summarize_sessions(db: Session, workspace_id: str | None, limit: int = 50, user_id: str | None = None) -> list[dict]:
    """One row per agent session: who, which agent, task, steps, tool calls, tokens, status, duration."""
    q = select(SessionEvent.session_id, func.min(SessionEvent.ts).label("started"),
               func.max(SessionEvent.ts).label("ended"),
               func.sum(case((SessionEvent.type == "tool_result", 1), else_=0)).label("tool_calls"),
               func.sum(case((SessionEvent.type == "model_step", 1), else_=0)).label("steps"))
    if workspace_id:
        q = q.where(SessionEvent.workspace_id == workspace_id)
    if user_id:
        q = q.where(SessionEvent.user_id == user_id)
    rows = db.execute(q.group_by(SessionEvent.session_id).order_by(func.max(SessionEvent.ts).desc())
                      .limit(limit)).all()
    if not rows:
        return []
    ids = [r.session_id for r in rows]
    heads = db.execute(select(SessionEvent).where(
        SessionEvent.session_id.in_(ids),
        SessionEvent.type.in_(["agent_start", "agent_end", "usage", "error"])).order_by(SessionEvent.id)).scalars().all()
    meta: dict[str, dict] = {}
    for e in heads:
        m = meta.setdefault(e.session_id, {})
        if e.type == "agent_start" and "agent" not in m:
            m.update(agent=e.payload.get("agent"), task=e.payload.get("task"), workspace_id=e.workspace_id,
                     user_id=e.user_id, analysis_id=e.payload.get("analysis_id"), paper_id=e.payload.get("paper_id"))
        elif e.type == "agent_end" and e.payload.get("agent") == m.get("agent"):
            m["status"] = e.payload.get("status", "done")
        elif e.type == "usage":
            m["input_tokens"] = m.get("input_tokens", 0) + int(e.payload.get("input_tokens", 0) or 0)
            m["output_tokens"] = m.get("output_tokens", 0) + int(e.payload.get("output_tokens", 0) or 0)
        elif e.type == "error":
            m["status"] = "failed"
            m["error"] = e.payload.get("message")
    users = {u.id: u for u in db.scalars(select(User).where(
        User.id.in_({m.get("user_id") for m in meta.values() if m.get("user_id")}))).all()}
    wss = {w.id: w for w in db.scalars(select(Workspace).where(
        Workspace.id.in_({m.get("workspace_id") for m in meta.values() if m.get("workspace_id")}))).all()}
    out = []
    for r in rows:
        m = meta.get(r.session_id, {})
        u = users.get(m.get("user_id"))
        w = wss.get(m.get("workspace_id"))
        out.append({
            "session_id": r.session_id, "agent": m.get("agent") or "agent", "task": (m.get("task") or "")[:300],
            "user": {"id": u.id, "email": u.email, "name": u.name} if u else None,
            "workspace": {"id": w.id, "name": w.name} if w else None,
            "analysis_id": m.get("analysis_id"), "paper_id": m.get("paper_id"),
            "status": m.get("status") or ("running" if (datetime.now(timezone.utc) - r.ended) < timedelta(minutes=6)
                                          else "incomplete"),
            "error": m.get("error"), "steps": int(r.steps or 0), "tool_calls": int(r.tool_calls or 0),
            "input_tokens": m.get("input_tokens", 0), "output_tokens": m.get("output_tokens", 0),
            "started_at": r.started, "ended_at": r.ended,
            "duration_s": round((r.ended - r.started).total_seconds(), 1),
        })
    return out


def session_timeline(db: Session, session_id: str, workspace_id: str | None) -> list[dict]:
    q = select(SessionEvent).where(SessionEvent.session_id == session_id)
    if workspace_id:
        q = q.where(SessionEvent.workspace_id == workspace_id)
    ev = db.scalars(q.order_by(SessionEvent.id)).all()
    if not ev:
        raise HTTPException(404, "session not found")
    return [{"id": e.id, "type": e.type, "payload": e.payload, "ts": e.ts} for e in ev]


def audit_rows(db: Session, *, workspace_id: str | None = None, limit: int = 200) -> list[dict]:
    q = (select(AuditLog, User.email, Workspace.name).outerjoin(User, User.id == AuditLog.user_id)
         .outerjoin(Workspace, Workspace.id == AuditLog.workspace_id))
    if workspace_id:
        q = q.where(AuditLog.workspace_id == workspace_id)
    rows = db.execute(q.order_by(AuditLog.ts.desc()).limit(limit)).all()
    return [{"id": a.id, "ts": a.ts, "action": a.action, "target": a.target, "user_email": email,
             "workspace": wname, "workspace_id": a.workspace_id} for a, email, wname in rows]


@router.get("/workspaces/{workspace_id}/activity")
def workspace_activity(limit: int = 50, ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    return summarize_sessions(db, ws.id, min(limit, 200))


@router.get("/workspaces/{workspace_id}/activity/{session_id}")
def workspace_session(session_id: str, ctx=Depends(require("viewer")), db: Session = Depends(get_db)):
    ws, _ = ctx
    return session_timeline(db, session_id, ws.id)


@router.get("/workspaces/{workspace_id}/audit")
def workspace_audit(limit: int = 200, ctx=Depends(require("admin")), db: Session = Depends(get_db)):
    ws, _ = ctx
    return audit_rows(db, workspace_id=ws.id, limit=min(limit, 1000))


# ---------------------------------------------------------------- platform admin
@router.get("/admin/overview")
def admin_overview(_: Principal = Depends(require_admin), db: Session = Depends(get_db)):
    def n(model, *where):
        return db.scalar(select(func.count()).select_from(model).where(*where)) or 0

    since = datetime.now(timezone.utc) - timedelta(days=7)
    tokens = db.execute(select(
        func.coalesce(func.sum(SessionEvent.payload["input_tokens"].as_float()), 0),
        func.coalesce(func.sum(SessionEvent.payload["output_tokens"].as_float()), 0)).where(
        SessionEvent.type == "usage")).one()
    by_status = dict(db.execute(select(Paper.status, func.count()).group_by(Paper.status)).all())
    by_kind = dict(db.execute(select(Analysis.kind, func.count()).group_by(Analysis.kind)).all())
    daily = db.execute(select(func.date_trunc("day", Paper.created_at).label("d"), func.count())
                       .where(Paper.created_at >= datetime.now(timezone.utc) - timedelta(days=30))
                       .group_by("d").order_by("d")).all()
    return {
        "users": n(User), "orgs": n(Org), "workspaces": n(Workspace),
        "papers": n(Paper), "papers_by_status": by_status, "claims": n(Claim),
        "verified_claims": n(Claim, Claim.verified.is_(True)), "equations": n(Equation), "results": n(Result),
        "concepts": n(Concept), "repositories": n(Repository), "analyses": n(Analysis), "analyses_by_kind": by_kind,
        "agent_sessions": db.scalar(select(func.count(func.distinct(SessionEvent.session_id)))) or 0,
        "agent_sessions_7d": db.scalar(select(func.count(func.distinct(SessionEvent.session_id)))
                                       .where(SessionEvent.ts >= since)) or 0,
        "jobs_failed": n(Job, Job.status == "failed"), "jobs_pending": n(Job, Job.status.in_(["queued", "running"])),
        "input_tokens": int(tokens[0]), "output_tokens": int(tokens[1]),
        "papers_per_day": [{"date": d.date().isoformat(), "count": c} for d, c in daily],
    }


@router.get("/admin/papers")
def admin_papers(status: str | None = None, q: str | None = None, limit: int = 500,
                 _: Principal = Depends(require_admin), db: Session = Depends(get_db)):
    def count_by(model):
        return dict(db.execute(select(model.paper_id, func.count()).group_by(model.paper_id)).all())

    claims, eqs, res, ans = count_by(Claim), count_by(Equation), count_by(Result), count_by(Analysis)
    stmt = (select(Paper, Workspace.name, Org.name, Org.id).join(Workspace, Workspace.id == Paper.workspace_id)
            .join(Org, Org.id == Workspace.org_id))
    if status:
        stmt = stmt.where(Paper.status == status)
    if q:
        stmt = stmt.where(Paper.title.ilike(f"%{q}%"))
    rows = db.execute(stmt.order_by(Paper.created_at.desc()).limit(min(limit, 2000))).all()
    return [{"id": p.id, "title": p.title or p.source, "authors": p.authors or [], "year": p.year,
             "arxiv_id": p.arxiv_id, "status": p.status, "error": p.error, "created_at": p.created_at,
             "workspace_id": p.workspace_id, "workspace": wname, "org": oname, "org_id": oid,
             "claims": claims.get(p.id, 0), "equations": eqs.get(p.id, 0), "results": res.get(p.id, 0),
             "analyses": ans.get(p.id, 0)} for p, wname, oname, oid in rows]


@router.get("/admin/users")
def admin_users(_: Principal = Depends(require_admin), db: Session = Depends(get_db)):
    users = db.scalars(select(User).order_by(User.created_at.desc()).limit(1000)).all()
    mem = db.execute(select(Membership.user_id, Org.name, Membership.role).join(Org, Org.id == Membership.org_id)).all()
    orgs: dict[str, list] = {}
    for uid, oname, role in mem:
        orgs.setdefault(uid, []).append({"org": oname, "role": role})
    sessions = dict(db.execute(select(SessionEvent.user_id, func.count(func.distinct(SessionEvent.session_id)))
                               .group_by(SessionEvent.user_id)).all())
    return [{"id": u.id, "email": u.email, "name": u.name, "is_admin": is_platform_admin(u),
             "created_at": u.created_at, "last_login_at": u.last_login_at, "orgs": orgs.get(u.id, []),
             "agent_sessions": sessions.get(u.id, 0)} for u in users]


@router.get("/admin/activity")
def admin_activity(limit: int = 100, _: Principal = Depends(require_admin), db: Session = Depends(get_db)):
    return summarize_sessions(db, None, min(limit, 500))


@router.get("/admin/activity/{session_id}")
def admin_session(session_id: str, _: Principal = Depends(require_admin), db: Session = Depends(get_db)):
    return session_timeline(db, session_id, None)


@router.get("/admin/audit")
def admin_audit(limit: int = 300, _: Principal = Depends(require_admin), db: Session = Depends(get_db)):
    return audit_rows(db, limit=min(limit, 2000))
