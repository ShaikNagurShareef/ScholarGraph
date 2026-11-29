"""PDF annotations: locate claims, results, equations, figures and tables on the source PDF, explain each crisply,
and export an annotated PDF whose highlights carry the explanation as a hover note."""

from __future__ import annotations

import io
import json
import logging
import re

from pydantic import BaseModel
from rapidfuzz import fuzz
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from .config import get_settings
from .db import Annotation, Claim, Equation, Paper, Result
from .llm import get_provider

log = logging.getLogger("scholargraph.annotate")

COLORS = {  # RGB 0..1 for PDF highlights (match the web palette)
    "claim": (0.36, 0.50, 0.98),
    "limitation": (0.97, 0.56, 0.03),
    "result": (0.07, 0.72, 0.51),
    "equation": (0.87, 0.15, 0.56),
    "figure": (0.48, 0.35, 0.97),
    "table": (0.05, 0.58, 0.52),
}
CAPTION_RE = re.compile(r"^\s*(Figure|Fig\.|Table)\s*([0-9]+|[IVX]+)\s*[:.|]", re.I)


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


class PageIndex:
    """Words of a page concatenated into one normalized string, with a char -> word index map."""

    def __init__(self, page):
        self.page = page
        self.words = page.get_text("words")  # x0, y0, x1, y1, word, block, line, wno
        chars, owner = [], []
        for i, w in enumerate(self.words):
            t = _norm(w[4])
            chars.append(t)
            owner.extend([i] * len(t))
        self.text = "".join(chars)
        self.owner = owner

    def locate(self, quote: str, threshold: float = 86) -> list[list[float]] | None:
        q = _norm(quote)[:260]
        if len(q) < 12 or not self.text:
            return None
        start = self.text.find(q)
        if start >= 0:
            end = start + len(q)
        else:
            al = fuzz.partial_ratio_alignment(q, self.text, score_cutoff=threshold)
            if al is None:
                return None
            start, end = al.dest_start, al.dest_end
        if end <= start:
            return None
        idx = sorted(set(self.owner[start:end]))
        return _line_rects([self.words[i] for i in idx])


def _line_rects(words: list) -> list[list[float]]:
    lines: dict[tuple, list[float]] = {}
    for x0, y0, x1, y1, _w, b, ln, _n in words:
        r = lines.get((b, ln))
        lines[(b, ln)] = [min(r[0], x0), min(r[1], y0), max(r[2], x1), max(r[3], y1)] if r else [x0, y0, x1, y1]
    return [[round(v, 2) for v in r] for r in lines.values()]


def _page_order(hint: int | None, n: int) -> list[int]:
    if not hint or hint < 1 or hint > n:
        return list(range(n))
    h = hint - 1
    near = [h, h - 1, h + 1, h - 2, h + 2]
    return [p for p in near if 0 <= p < n] + [p for p in range(n) if p not in near]


class Explanation(BaseModel):
    id: str
    explanation: str


class Explanations(BaseModel):
    items: list[Explanation]


def build_annotations(db: Session, paper: Paper) -> int:
    import pymupdf

    pdf = db.scalar(select(Paper.pdf).where(Paper.id == paper.id))
    if not pdf:
        return 0
    doc = pymupdf.open(stream=pdf, filetype="pdf")
    pages = [PageIndex(doc[i]) for i in range(min(len(doc), 80))]
    items: list[dict] = []

    for c in db.scalars(select(Claim).where(Claim.paper_id == paper.id)).all():
        if not c.quote:
            continue
        for p in _page_order(c.page, len(pages)):
            rects = pages[p].locate(c.quote)
            if rects:
                kind = "limitation" if c.kind == "limitation" else "claim"
                items.append({"kind": kind, "ref_id": c.id, "page": p + 1, "rects": rects,
                              "label": f"{c.kind.capitalize()} claim", "text": c.text,
                              "fallback": c.text, "ctx": c.quote[:400]})
                break

    seen_res: set[tuple] = set()
    for r in db.scalars(select(Result).where(Result.paper_id == paper.id)).all():
        if not r.quote:
            continue
        for p in range(len(pages)):
            rects = pages[p].locate(r.quote, threshold=90)
            if rects:
                key = (p, tuple(map(tuple, rects)))
                if key in seen_res:
                    break
                seen_res.add(key)
                items.append({"kind": "result", "ref_id": r.id, "page": p + 1, "rects": rects,
                              "label": f"{r.metric} on {r.dataset}",
                              "text": f"{r.method}: {r.value} {r.metric} on {r.dataset}",
                              "fallback": f"{r.method} scores {r.value} {r.metric} on {r.dataset}"
                                          + (" (proposed method)." if r.is_proposed else " (baseline)."),
                              "ctx": r.quote[:300]})
                break

    for e in db.scalars(select(Equation).where(Equation.paper_id == paper.id)).all():
        if not e.label:
            continue
        for p in _page_order(e.page, len(pages)):
            page = pages[p].page
            hits = page.search_for(f"({e.label})")
            if not hits:
                continue
            lab = hits[0]
            band = [b for b in page.get_text("blocks") if b[1] <= lab.y1 + 4 and b[3] >= lab.y0 - 4]
            if band:
                x0 = min(b[0] for b in band)
                y0 = min(b[1] for b in band)
                x1 = max(max(b[2] for b in band), lab.x1)
                y1 = max(b[3] for b in band)
                rect = [round(x0, 2), round(y0, 2), round(x1, 2), round(y1, 2)]
            else:
                rect = [round(lab.x0 - 300, 2), round(lab.y0 - 6, 2), round(lab.x1, 2), round(lab.y1 + 6, 2)]
            items.append({"kind": "equation", "ref_id": e.id, "page": p + 1, "rects": [rect],
                          "label": f"Equation {e.label}", "text": e.latex,
                          "fallback": e.description or f"{(e.role or 'equation').replace('_', ' ').capitalize()}.",
                          "ctx": f"{e.latex[:300]} — {e.description}"})
            break

    for p, pi in enumerate(pages):
        for b in pi.page.get_text("blocks"):
            text = (b[4] or "").strip()
            m = CAPTION_RE.match(text)
            if not m:
                continue
            kind = "table" if m.group(1).lower().startswith("tab") else "figure"
            items.append({"kind": kind, "ref_id": None, "page": p + 1,
                          "rects": [[round(b[0], 2), round(b[1], 2), round(b[2], 2), round(b[3], 2)]],
                          "label": f"{'Table' if kind == 'table' else 'Figure'} {m.group(2)}",
                          "text": " ".join(text.split())[:600], "fallback": " ".join(text.split())[:220],
                          "ctx": " ".join(text.split())[:600]})
    doc.close()

    # crisp explanations in one batched call
    if items:
        payload = [{"id": str(i), "type": it["kind"], "label": it["label"], "content": it["ctx"]}
                   for i, it in enumerate(items[:90])]
        try:
            res: Explanations = get_provider().generate(
                f"PAPER: {paper.title}\nTL;DR: {paper.tldr}\n\nFor each highlighted item write ONE crisp explanation "
                "(max 28 words) for a researcher hovering over it: what it says and why it matters. No preamble, "
                "no restating the label.\n\n" + json.dumps(payload, ensure_ascii=False),
                schema=Explanations, model=get_settings().sg_model_fast)
            for ex in res.items:
                if ex.id.isdigit() and int(ex.id) < len(items):
                    items[int(ex.id)]["explanation"] = ex.explanation.strip()
        except Exception as e:  # noqa: BLE001 — fall back to extracted text
            log.warning("annotation explanations failed: %s", e)

    db.execute(delete(Annotation).where(Annotation.paper_id == paper.id))
    for it in items:
        db.add(Annotation(workspace_id=paper.workspace_id, paper_id=paper.id, kind=it["kind"], ref_id=it["ref_id"],
                          page=it["page"], rects=it["rects"], label=it["label"][:200], text=it["text"],
                          explanation=it.get("explanation") or it["fallback"]))
    db.flush()
    return len(items)


def page_sizes(pdf: bytes) -> list[list[float]]:
    import pymupdf

    doc = pymupdf.open(stream=pdf, filetype="pdf")
    sizes = [[round(doc[i].rect.width, 2), round(doc[i].rect.height, 2)] for i in range(len(doc))]
    doc.close()
    return sizes


def annotated_pdf(pdf: bytes, annotations: list[Annotation], title: str = "") -> bytes:
    import pymupdf

    doc = pymupdf.open(stream=pdf, filetype="pdf")
    for a in annotations:
        if a.page < 1 or a.page > len(doc):
            continue
        page = doc[a.page - 1]
        quads = [pymupdf.Rect(*r).quad for r in a.rects if len(r) == 4]
        if not quads:
            continue
        annot = page.add_highlight_annot(quads)
        annot.set_colors(stroke=COLORS.get(a.kind, (1, 0.85, 0)))
        annot.set_opacity(0.35)
        annot.set_info(title=f"ScholarGraph · {a.label}", content=a.explanation, subject=a.kind.capitalize())
        annot.update()
    meta = doc.metadata or {}
    meta["producer"] = "ScholarGraph"
    if title:
        meta["title"] = title
    doc.set_metadata(meta)
    out = io.BytesIO()
    doc.save(out, garbage=3, deflate=True)
    doc.close()
    return out.getvalue()
