"""Hybrid retrieval: Postgres full-text (BM25-like ts_rank_cd) + pgvector, fused with reciprocal rank fusion."""

from __future__ import annotations

import logging

from sqlalchemy import text
from sqlalchemy.orm import Session

from .llm import get_provider

log = logging.getLogger("scholargraph.retrieval")


def rrf(rankings: list[list[str]], k: int = 60) -> list[tuple[str, float]]:
    scores: dict[str, float] = {}
    for ranking in rankings:
        for i, cid in enumerate(ranking):
            scores[cid] = scores.get(cid, 0.0) + 1.0 / (k + i + 1)
    return sorted(scores.items(), key=lambda kv: -kv[1])


def search_chunks(db: Session, workspace_id: str, query: str, *, paper_id: str | None = None, k: int = 8) -> list[dict]:
    flt = "AND c.paper_id = :pid" if paper_id else ""
    params = {"ws": workspace_id, "q": query, "pid": paper_id, "n": k * 3}
    fts = db.execute(text(f"""
        SELECT c.id FROM chunks c
        WHERE c.workspace_id = :ws {flt} AND c.tsv @@ websearch_to_tsquery('english', :q)
        ORDER BY ts_rank_cd(c.tsv, websearch_to_tsquery('english', :q)) DESC LIMIT :n"""), params).scalars().all()
    if not fts:  # fall back to OR-semantics when the AND query is too strict
        words = [w for w in query.replace("'", " ").split() if len(w) > 2][:12]
        if words:
            params["q2"] = " | ".join(words)
            fts = db.execute(text(f"""
                SELECT c.id FROM chunks c
                WHERE c.workspace_id = :ws {flt} AND c.tsv @@ to_tsquery('english', :q2)
                ORDER BY ts_rank_cd(c.tsv, to_tsquery('english', :q2)) DESC LIMIT :n"""), params).scalars().all()
    vec: list[str] = []
    try:
        qv = get_provider().embed([query], task="RETRIEVAL_QUERY")[0]
        params["v"] = str(qv)
        vec = db.execute(text(f"""
            SELECT c.id FROM chunks c
            WHERE c.workspace_id = :ws {flt} AND c.embedding IS NOT NULL
            ORDER BY c.embedding <=> CAST(:v AS vector) LIMIT :n"""), params).scalars().all()
    except Exception as e:  # noqa: BLE001
        log.info("vector search unavailable: %s", e)
    fused = rrf([list(fts), list(vec)])[:k]
    if not fused:
        return []
    ids = [cid for cid, _ in fused]
    rows = db.execute(text("""
        SELECT c.id, c.paper_id, c.section, c.page, c.text, p.title
        FROM chunks c JOIN papers p ON p.id = c.paper_id WHERE c.id = ANY(:ids)"""), {"ids": ids}).mappings().all()
    by_id = {r["id"]: dict(r) for r in rows}
    out = []
    for cid, score in fused:
        r = by_id.get(cid)
        if r:
            out.append({"chunk_id": r["id"], "paper_id": r["paper_id"], "paper_title": r["title"],
                        "section": r["section"], "page": r["page"], "text": r["text"], "score": round(score, 4)})
    return out
