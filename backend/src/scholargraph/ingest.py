"""Ingestion pipeline: resolve -> parse -> chunk -> Pass A (knowledge) -> Pass B (math) -> canonicalize -> write+index."""

from __future__ import annotations

import hashlib
import logging
from typing import Callable, Literal

from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from . import external as ext
from .config import get_settings
from .db import (
    Author,
    Chunk,
    Claim,
    Concept,
    ConceptAlias,
    ConceptRelation,
    Equation,
    Paper,
    PaperAuthor,
    PaperConcept,
    Repository,
    Result,
    Theorem,
)
from .llm import get_provider
from .textutil import (
    ChunkData,
    acronym_alias,
    chunk_pages,
    html_to_text,
    norm_for_match,
    normalize_name,
    parse_pdf,
    verify_quote,
)

log = logging.getLogger("scholargraph.ingest")

ConceptKind = Literal["task", "method", "model", "dataset", "metric", "theory", "tool"]
PaperRole = Literal["introduces", "uses", "evaluates_on", "compares_to", "extends", "critiques"]
Relation = Literal["is_a", "part_of", "variant_of", "uses", "improves_on", "alternative_to"]
ClaimKind = Literal["contribution", "empirical", "theoretical", "methodological", "limitation"]
EqRole = Literal["definition", "objective", "update_rule", "bound", "assumption", "derived"]


# ------------------------------------------------------------------ extraction schemas
class XConcept(BaseModel):
    name: str
    kind: ConceptKind
    role: PaperRole
    description: str = Field(description="one-sentence definition as used in this paper")


class XRelation(BaseModel):
    source: str
    relation: Relation
    target: str
    evidence: str


class XClaim(BaseModel):
    kind: ClaimKind
    text: str = Field(description="the claim, paraphrased in one sentence")
    quote: str = Field(description="VERBATIM supporting quote copied exactly from the paper text")
    page: int
    concepts: list[str]


class XResult(BaseModel):
    method: str
    dataset: str
    metric: str
    value: str
    setting: str
    is_proposed: bool
    quote: str = Field(description="VERBATIM text or table row containing the number")


class PassA(BaseModel):
    title: str
    tldr: str
    problem_statement: str
    venue: str
    year: int
    authors: list[str]
    concepts: list[XConcept]
    relations: list[XRelation]
    claims: list[XClaim]
    results: list[XResult]
    repository_urls: list[str]


class XSymbol(BaseModel):
    symbol: str
    meaning: str


class XEquation(BaseModel):
    label: str = Field(description="equation number as printed, e.g. '1' or '3.2'; empty if unnumbered")
    latex: str
    role: EqRole
    description: str
    page: int
    symbols: list[XSymbol]
    depends_on: list[str] = Field(description="labels of earlier equations this one uses")


class XTheorem(BaseModel):
    kind: Literal["theorem", "lemma", "proposition", "corollary"]
    label: str
    statement: str
    assumptions: list[str]
    proof_sketch: str


class PassB(BaseModel):
    equations: list[XEquation]
    theorems: list[XTheorem]


PASS_A_SYS = """You are the extraction engine of a research knowledge graph. Extract structured knowledge from the paper.
Rules: every claim and result MUST include a verbatim quote copied character-for-character from the provided text
(no paraphrase inside `quote`). Use the [[PAGE n]] markers for page numbers. Concepts: canonical names (expand acronyms,
e.g. 'Vision Transformer (ViT)'). Extract 8-40 concepts, 5-25 claims (include stated limitations), all reported
numeric results from tables/text (max 60), and every code repository URL mentioned. If unknown, use '' or 0."""

PASS_B_SYS = """You are the math extraction engine. Extract every display equation (as clean LaTeX, no $ delimiters),
with its printed label, role, page (from [[PAGE n]] markers), the meaning of every symbol, and which earlier equation
labels it depends on. Also extract theorems/lemmas/propositions with their assumptions. Max 60 equations."""


# ------------------------------------------------------------------ resolve
def resolve_source(source: str) -> tuple[dict, bytes | None, list[str] | None]:
    """Return (metadata, pdf_bytes, pages_if_html)."""
    s = get_settings()
    max_bytes = s.max_pdf_mb * 1024 * 1024
    src = source.strip()
    meta: dict = {}
    pdf_url: str | None = None
    arxiv_id = ext.parse_arxiv_id(src)
    if arxiv_id:
        meta = ext.arxiv_metadata(arxiv_id) or {}
        meta["arxiv_id"] = arxiv_id
        pdf_url = f"https://arxiv.org/pdf/{arxiv_id}"
    elif (m := ext.DOI_RE.search(src)) and ("doi.org" in src or src.startswith("10.")):
        doi = m.group(1).rstrip(".")
        meta = ext.openalex_by_doi(doi) or {}
        meta["doi"] = doi
        pdf_url = meta.get("pdf_url")
        if not pdf_url:
            raise ValueError("No open-access PDF found for this DOI; please upload the PDF.")
    elif "openreview.net" in src and "id=" in src:
        pid = src.split("id=")[1].split("&")[0]
        pdf_url = f"https://openreview.net/pdf?id={pid}"
        meta["url"] = src
    elif src.startswith("http"):
        pdf_url = src
        meta["url"] = src
    else:
        # treat as free-text title search
        hits = ext.openalex_search(src, limit=1)
        if not hits or not hits[0].get("pdf_url"):
            raise ValueError("Could not resolve source. Use an arXiv ID, DOI, PDF URL, or upload a PDF.")
        meta = hits[0]
        pdf_url = hits[0]["pdf_url"]

    r = ext.http_get(pdf_url, max_bytes=max_bytes, timeout=60)
    if r.status_code != 200:
        raise ValueError(f"Download failed with HTTP {r.status_code}")
    ctype = r.headers.get("content-type", "")
    if "pdf" in ctype or r.content[:4] == b"%PDF":
        return meta, r.content, None
    text = html_to_text(r.text)
    return meta, None, [text[i:i + 6000] for i in range(0, min(len(text), 300_000), 6000)]


# ------------------------------------------------------------------ canonicalization (repository layer)
class ConceptResolver:
    def __init__(self, db: Session, workspace_id: str):
        self.db, self.ws = db, workspace_id
        self.cache: dict[tuple[str, str], str] = {}

    def resolve(self, name: str, kind: str, description: str = "") -> str:
        norm = normalize_name(name)
        key = (kind, norm)
        if key in self.cache:
            return self.cache[key]
        alias = self.db.scalar(select(ConceptAlias).where(
            ConceptAlias.workspace_id == self.ws, ConceptAlias.kind == kind, ConceptAlias.alias_norm == norm))
        if alias:
            self.cache[key] = alias.concept_id
            return alias.concept_id
        c = self.db.scalar(select(Concept).where(
            Concept.workspace_id == self.ws, Concept.kind == kind, Concept.norm_name == norm))
        if c is None:
            acr = acronym_alias(name)
            if acr:
                a2 = self.db.scalar(select(ConceptAlias).where(
                    ConceptAlias.workspace_id == self.ws, ConceptAlias.kind == kind, ConceptAlias.alias_norm == acr))
                if a2:
                    self.cache[key] = a2.concept_id
                    return a2.concept_id
            c = Concept(workspace_id=self.ws, kind=kind, canonical_name=name.strip()[:300], norm_name=norm,
                        description=description)
            self.db.add(c)
            self.db.flush()
            for al in {norm, acr} - {None}:
                self.db.add(ConceptAlias(workspace_id=self.ws, concept_id=c.id, kind=kind, alias_norm=al))
            self.db.flush()
        self.cache[key] = c.id
        return c.id

    def find_any(self, name: str) -> str | None:
        norm = normalize_name(name)
        for (_, n), cid in self.cache.items():
            if n == norm:
                return cid
        a = self.db.scalar(select(ConceptAlias).where(ConceptAlias.workspace_id == self.ws,
                                                      ConceptAlias.alias_norm == norm))
        return a.concept_id if a else None


# ------------------------------------------------------------------ pipeline
def _paper_text(chunks: list[ChunkData], limit: int) -> str:
    out, page = [], 0
    for c in chunks:
        if c.page != page:
            out.append(f"\n[[PAGE {c.page}]]")
            page = c.page
        out.append(c.text)
    return "\n".join(out)[:limit]


def _locate(quote: str, chunks: list[Chunk], norms: list[str]) -> Chunk | None:
    q = norm_for_match(quote)[:120]
    for ch, n in zip(chunks, norms):
        if q and q in n:
            return ch
    return None


def ingest_paper(db: Session, paper: Paper, progress: Callable[[str], None] = lambda _m: None) -> None:
    s = get_settings()
    llm = get_provider()
    ws = paper.workspace_id

    # 1. resolve + 2. parse
    progress("resolving source")
    pages: list[str]
    if paper.pdf:
        pages = parse_pdf(paper.pdf)
        meta: dict = {}
        if paper.source and not paper.source.startswith("upload:"):
            pass
    else:
        meta, pdf, html_pages = resolve_source(paper.source)
        if pdf:
            paper.pdf = pdf
            pages = parse_pdf(pdf)
        else:
            pages = html_pages or []
    if not pages or sum(len(p) for p in pages) < 500:
        raise ValueError("Could not extract text from the document (scanned PDF? OCR is not enabled).")
    paper.content_hash = hashlib.sha256("".join(pages).encode()).hexdigest()
    for k in ("title", "abstract", "doi", "arxiv_id", "year", "venue", "url", "authors"):
        if meta.get(k) and not getattr(paper, k):
            setattr(paper, k, meta[k])
    paper.meta = {**(paper.meta or {}), "published": meta.get("published"), "openalex_id": meta.get("openalex_id")}

    # 3. chunk
    progress("chunking")
    cdata = chunk_pages(pages)
    db.execute(delete(Chunk).where(Chunk.paper_id == paper.id))
    for model in (Claim, Equation, Result, Theorem, Repository, ConceptRelation):
        db.execute(delete(model).where(model.paper_id == paper.id))
    db.execute(delete(PaperConcept).where(PaperConcept.paper_id == paper.id))
    db.execute(delete(PaperAuthor).where(PaperAuthor.paper_id == paper.id))
    chunk_rows = [Chunk(workspace_id=ws, paper_id=paper.id, ord=c.ord, section=c.section, page=c.page, text=c.text)
                  for c in cdata]
    db.add_all(chunk_rows)
    db.flush()
    full = _paper_text(cdata, s.max_paper_chars)
    paper.full_text = full
    full_norm = norm_for_match(full)
    chunk_norms = [norm_for_match(c.text) for c in chunk_rows]

    # 4. Pass A
    progress("extracting knowledge (pass A)")
    a: PassA = llm.generate(f"PAPER TEXT:\n{full}", system=PASS_A_SYS, schema=PassA, model=s.sg_model_lead)
    # 5. Pass B (math-dense papers only)
    math_density = full.count("=") + full.count("∑") + full.count("∂")
    b = PassB(equations=[], theorems=[])
    if math_density > 15:
        progress("extracting math (pass B)")
        b = llm.generate(f"PAPER TEXT:\n{full}", system=PASS_B_SYS, schema=PassB, model=s.sg_model_lead)

    # 6. canonicalize + write
    progress("canonicalizing and writing")
    paper.title = paper.title or a.title
    paper.tldr = a.tldr
    paper.problem_statement = a.problem_statement
    paper.year = paper.year or (a.year or None)
    paper.venue = paper.venue or (a.venue or None)
    if not paper.authors:
        paper.authors = a.authors
    if not paper.abstract and chunk_rows:
        paper.abstract = chunk_rows[0].text[:1500]

    for pos, name in enumerate(paper.authors or []):
        norm = normalize_name(name)
        au = db.scalar(select(Author).where(Author.workspace_id == ws, Author.norm_name == norm))
        if au is None:
            au = Author(workspace_id=ws, name=name, norm_name=norm)
            db.add(au)
            db.flush()
        db.merge(PaperAuthor(paper_id=paper.id, author_id=au.id, position=pos))

    cr = ConceptResolver(db, ws)
    seen_pc: set[tuple[str, str]] = set()
    for c in a.concepts:
        if not c.name.strip():
            continue
        cid = cr.resolve(c.name, c.kind, c.description)
        if (cid, c.role) not in seen_pc:
            seen_pc.add((cid, c.role))
            db.add(PaperConcept(paper_id=paper.id, concept_id=cid, role=c.role, workspace_id=ws))
    for r in a.relations:
        src, dst = cr.find_any(r.source), cr.find_any(r.target)
        if src and dst and src != dst:
            db.add(ConceptRelation(workspace_id=ws, src_id=src, dst_id=dst, relation=r.relation, paper_id=paper.id,
                                   evidence=r.evidence[:1000]))
    for c in a.claims:
        ok = verify_quote(c.quote, full_norm)
        ch = _locate(c.quote, chunk_rows, chunk_norms) if ok else None
        db.add(Claim(workspace_id=ws, paper_id=paper.id, kind=c.kind, text=c.text, quote=c.quote[:2000],
                     verified=ok, confidence="high" if ok else "low", page=(ch.page if ch else c.page or None),
                     section=(ch.section if ch else ""), chunk_id=ch.id if ch else None, concepts=c.concepts))
    for r in a.results:
        ok = verify_quote(r.quote, full_norm, threshold=85) or (norm_for_match(r.value) in full_norm)
        db.add(Result(workspace_id=ws, paper_id=paper.id, method=r.method[:300], dataset=r.dataset[:300],
                      metric=r.metric[:300], value=r.value[:100], setting=r.setting, is_proposed=r.is_proposed,
                      quote=r.quote[:1000], verified=ok,
                      method_concept_id=cr.resolve(r.method, "method") if r.method else None,
                      dataset_concept_id=cr.resolve(r.dataset, "dataset") if r.dataset else None,
                      metric_concept_id=cr.resolve(r.metric, "metric") if r.metric else None))
    for eq in b.equations:
        db.add(Equation(workspace_id=ws, paper_id=paper.id, label=eq.label[:50], latex=eq.latex, role=eq.role,
                        page=eq.page or None, description=eq.description,
                        symbols=[sy.model_dump() for sy in eq.symbols], depends_on=eq.depends_on))
    for th in b.theorems:
        db.add(Theorem(workspace_id=ws, paper_id=paper.id, kind=th.kind, label=th.label, statement=th.statement,
                       assumptions=th.assumptions, proof_sketch=th.proof_sketch))
    urls = set(a.repository_urls) | {m.group(0) for m in ext.GITHUB_RE.finditer(full)}
    for u in list(urls)[:10]:
        m = ext.GITHUB_RE.search(u)
        if m:
            db.add(Repository(workspace_id=ws, paper_id=paper.id, url=f"https://github.com/{m.group(1)}/{m.group(2)}".rstrip("."),
                              source="paper"))
    db.flush()

    # 7. index (embeddings)
    progress("embedding chunks")
    try:
        vecs = llm.embed([f"{c.section}\n{c.text}" for c in chunk_rows])
        for c, v in zip(chunk_rows, vecs):
            c.embedding = v
    except Exception as e:  # noqa: BLE001 — retrieval falls back to full-text search
        log.warning("embedding failed for paper %s: %s", paper.id, e)
    paper.status = "ready"
    paper.error = None
    if paper.pdf:
        progress("annotating PDF")
        try:
            from .annotate import build_annotations

            db.flush()
            build_annotations(db, paper)
        except Exception as e:  # noqa: BLE001 — annotations are rebuilt lazily by the reader
            log.warning("annotation build failed for %s: %s", paper.id, e)
    progress("done")
