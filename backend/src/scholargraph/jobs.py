"""Postgres-backed job queue (FOR UPDATE SKIP LOCKED) + worker threads. Scales horizontally: run more workers."""

from __future__ import annotations

import logging
import threading
import time
import traceback
from datetime import timedelta

from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

from . import graph as G
from .db import Analysis, Job, Paper, now
from .db import session as new_session

log = logging.getLogger("scholargraph.jobs")
MAX_ATTEMPTS = 3


def enqueue_ingest(db: Session, workspace_id: str, source: str, pdf: bytes | None = None,
                   filename: str | None = None) -> tuple[str, str]:
    from .external import parse_arxiv_id

    arxiv_id = parse_arxiv_id(source) if source else None
    if arxiv_id:  # idempotent on natural key
        existing = db.scalar(select(Paper).where(Paper.workspace_id == workspace_id, Paper.arxiv_id == arxiv_id))
        if existing and existing.status in ("ready", "queued", "processing"):
            job = db.scalar(select(Job).where(Job.paper_id == existing.id).order_by(Job.created_at.desc()))
            return existing.id, job.id if job else ""
    p = Paper(workspace_id=workspace_id, source=source or f"upload:{filename}", arxiv_id=arxiv_id, pdf=pdf,
              title=(filename or "").removesuffix(".pdf") if pdf else "", status="queued")
    db.add(p)
    db.flush()
    j = Job(workspace_id=workspace_id, kind="ingest", payload={"paper_id": p.id}, paper_id=p.id)
    db.add(j)
    db.commit()
    return p.id, j.id


def enqueue_analysis(db: Session, workspace_id: str, kind: str, paper_id: str | None, options: dict) -> tuple[str, str]:
    from .analyzers import ANALYZERS

    if kind not in ANALYZERS:
        raise ValueError(f"unknown analysis kind {kind}")
    if kind != "litreview" and not paper_id:
        raise ValueError("paper_id is required for this analysis")
    a = Analysis(workspace_id=workspace_id, paper_id=paper_id, kind=kind, options=options or {}, status="queued")
    db.add(a)
    db.flush()
    j = Job(workspace_id=workspace_id, kind="analysis", payload={"analysis_id": a.id}, paper_id=paper_id)
    db.add(j)
    db.commit()
    return a.id, j.id


def claim_job(db: Session, workspace_id: str | None = None) -> Job | None:
    flt = "AND workspace_id = :ws" if workspace_id else ""
    row = db.execute(text(f"""
        UPDATE jobs SET status='running', attempts=attempts+1, updated_at=now()
        WHERE id = (SELECT id FROM jobs WHERE status='queued' AND run_after <= now() {flt}
                    ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
        RETURNING id"""), {"ws": workspace_id}).scalar()
    db.commit()
    return db.get(Job, row) if row else None


def _progress(job_id: str):
    def f(msg: str) -> None:
        with new_session() as db:
            db.execute(update(Job).where(Job.id == job_id).values(progress=msg[:300]))
            db.commit()
    return f


def run_job(job: Job) -> None:
    from .analyzers import ANALYZERS
    from .harness.core import new_context
    from .ingest import ingest_paper

    with new_session() as db:
        if job.kind == "ingest":
            p = db.get(Paper, job.payload["paper_id"])
            if p is None:
                return
            p.status = "processing"
            db.commit()
            ingest_paper(db, p, _progress(job.id))
            db.commit()
            G.invalidate(p.workspace_id)
        elif job.kind == "analysis":
            a = db.get(Analysis, job.payload["analysis_id"])
            if a is None:
                return
            a.status = "running"
            db.commit()
            ctx = new_context(a.workspace_id, (a.options or {}).get("_user_id"))
            a.session_id = ctx.session_id
            p = db.get(Paper, a.paper_id) if a.paper_id else None
            if a.kind != "litreview" and (p is None or p.status != "ready"):
                raise ValueError("paper is not ready yet")
            _progress(job.id)(f"running {a.kind} analyzer")
            ctx.log_event("agent_start", {"agent": f"analyzer:{a.kind}", "task": a.kind, "analysis_id": a.id,
                                          "paper_id": a.paper_id, "options": {k: v for k, v in (a.options or {}).items()
                                                                              if not k.startswith("_")}})
            data, md = ANALYZERS[a.kind](db, ctx, p, a.options or {})
            a.data = {**data, "usage": {"input_tokens": ctx.usage.input_tokens,
                                        "output_tokens": ctx.usage.output_tokens, "calls": ctx.usage.calls}}
            a.markdown = md
            a.status = "done"
            a.error = None
            ctx.log_event("agent_end", {"agent": f"analyzer:{a.kind}", "analysis_id": a.id, "status": "done"})
            ctx.log_event("usage", {"input_tokens": ctx.usage.input_tokens, "output_tokens": ctx.usage.output_tokens,
                                    "calls": ctx.usage.calls})
            db.commit()
            G.invalidate(a.workspace_id)


def _fail(job: Job, err: str) -> None:
    with new_session() as db:
        j = db.get(Job, job.id)
        final = j.attempts >= MAX_ATTEMPTS or "ValueError" in err or "NetworkDenied" in err
        j.status = "failed" if final else "queued"
        j.error = err[-4000:]
        j.run_after = now() + timedelta(seconds=30 * j.attempts)
        if final:
            if j.kind == "ingest" and (p := db.get(Paper, j.payload.get("paper_id"))):
                p.status, p.error = "failed", err.splitlines()[-1][:1000]
            if j.kind == "analysis" and (a := db.get(Analysis, j.payload.get("analysis_id"))):
                a.status, a.error = "failed", err.splitlines()[-1][:1000]
        db.commit()


def execute(job: Job) -> None:
    try:
        run_job(job)
        with new_session() as db:
            db.execute(update(Job).where(Job.id == job.id).values(status="done", error=None))
            db.commit()
    except Exception as e:  # noqa: BLE001
        log.exception("job %s failed", job.id)
        _fail(job, f"ValueError: {e}" if isinstance(e, ValueError)
              else f"{type(e).__name__}: {e}\n{traceback.format_exc()[-2000:]}")


def drain(workspace_id: str | None = None, budget_s: float = 240.0) -> int:
    """Serverless worker: process queued jobs until the time budget is spent. Safe to call concurrently."""
    recover_stale(10)
    t0, n = time.time(), 0
    while time.time() - t0 < budget_s:
        with new_session() as db:
            job = claim_job(db, workspace_id)
        if job is None:
            break
        execute(job)
        n += 1
    return n


def worker_loop(stop: threading.Event, idle: float = 2.0) -> None:
    log.info("worker started")
    while not stop.is_set():
        try:
            with new_session() as db:
                job = claim_job(db)
            if job is None:
                stop.wait(idle)
                continue
            log.info("running job %s (%s)", job.id, job.kind)
            execute(job)
        except Exception:  # noqa: BLE001
            log.exception("worker loop error")
            time.sleep(5)


def recover_stale(minutes: int = 30) -> None:
    """Requeue jobs left 'running' by a crashed/restarted worker."""
    with new_session() as db:
        db.execute(text("UPDATE jobs SET status='queued' WHERE status='running' "
                        "AND updated_at < now() - make_interval(mins => :m)"), {"m": minutes})
        db.commit()


def start_workers(n: int) -> threading.Event:
    stop = threading.Event()
    recover_stale(0)
    for i in range(n):
        threading.Thread(target=worker_loop, args=(stop,), daemon=True, name=f"sg-worker-{i}").start()
    return stop


if __name__ == "__main__":
    from .config import get_settings
    from .db import init_db

    logging.basicConfig(level=logging.INFO)
    init_db()
    ev = start_workers(get_settings().workers)
    while True:
        time.sleep(3600)
