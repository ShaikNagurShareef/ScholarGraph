"""Pure text helpers: canonicalization, quote verification, PDF parsing and chunking."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from rapidfuzz import fuzz

_STOP_SUFFIX = re.compile(r"\b(model|method|framework|approach|network|architecture)s?$")


def normalize_name(name: str) -> str:
    """'Vision-Transformer', 'vision transformers' and 'Vision Transformer (ViT)' -> 'vision transformer'."""
    s = unicodedata.normalize("NFKC", name).lower().strip()
    s = re.sub(r"\(([^)]*)\)", " ", s)  # drop parenthetical acronyms; they go to the alias table
    s = re.sub(r"[_\-–—/]+", " ", s)
    s = re.sub(r"[^\w\s\.\+#@]", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > 4 and s.endswith("s") and not s.endswith("ss") and not s.endswith("us") and not s.endswith("is"):
        s = s[:-1]
    return s


def acronym_alias(name: str) -> str | None:
    m = re.search(r"\(([A-Za-z0-9\-]{2,15})\)", name)
    return normalize_name(m.group(1)) if m else None


def norm_for_match(s: str) -> str:
    s = unicodedata.normalize("NFKC", s)
    s = re.sub(r"-\s*\n\s*", "", s)  # de-hyphenate line breaks
    s = s.lower()
    s = re.sub(r"[^\w]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def verify_quote(quote: str, haystack_norm: str, threshold: int = 90) -> bool:
    """A quote is verified if it appears (normalized) in the text, or matches fuzzily above threshold."""
    q = norm_for_match(quote)
    if len(q) < 8:
        return False
    if q in haystack_norm:
        return True
    if len(q) > 400:
        q = q[:400]
    return fuzz.partial_ratio(q, haystack_norm) >= threshold if len(haystack_norm) < 2_000_000 else False


@dataclass
class ChunkData:
    ord: int
    section: str
    page: int
    text: str


HEADING_RE = re.compile(
    r"^(?:(?:\d{1,2}(?:\.\d{1,2}){0,2})\.?\s+[A-Z][A-Za-z0-9 ,:\-–&()/]{2,80}"
    r"|(?:Abstract|Introduction|Related Work|Background|Method(?:s|ology)?|Approach|Experiments?|Results|"
    r"Discussion|Conclusions?|Limitations|Acknowledg(?:e)?ments|References|Appendix(?: [A-Z])?)\b.{0,60})$"
)


def chunk_pages(pages: list[str], target: int = 1600) -> list[ChunkData]:
    """Section-aware chunking that keeps the page number of every chunk."""
    chunks: list[ChunkData] = []
    section = "Front matter"
    buf: list[str] = []
    buf_page = 1
    size = 0

    def flush(page: int) -> None:
        nonlocal buf, size
        t = "\n".join(buf).strip()
        if t:
            chunks.append(ChunkData(len(chunks), section, page, t))
        buf, size = [], 0

    for pno, ptxt in enumerate(pages, start=1):
        if buf:
            flush(buf_page)
        buf_page = pno
        for line in ptxt.splitlines():
            ls = line.strip()
            if not ls:
                continue
            if len(ls) < 90 and HEADING_RE.match(ls):
                flush(buf_page)
                section = ls[:200]
                buf_page = pno
            buf.append(ls)
            size += len(ls) + 1
            if size >= target:
                flush(buf_page)
                buf_page = pno
        if buf:
            flush(buf_page)
    return chunks


def parse_pdf(data: bytes, max_pages: int = 80) -> list[str]:
    import pymupdf

    doc = pymupdf.open(stream=data, filetype="pdf")
    pages = [clean_text(doc[i].get_text("text")) for i in range(min(len(doc), max_pages))]
    doc.close()
    return pages


_CTRL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


def clean_text(s: str) -> str:
    """Drop NUL and other control characters PDFs sometimes contain (Postgres rejects NUL in text)."""
    return _CTRL.sub("", s or "")


def html_to_text(html: str) -> str:
    html = re.sub(r"(?is)<(script|style|nav|footer|header)[^>]*>.*?</\1>", " ", html)
    html = re.sub(r"(?i)<br\s*/?>|</p>|</h\d>|</li>|</div>", "\n", html)
    t = re.sub(r"<[^>]+>", " ", html)
    t = re.sub(r"&nbsp;", " ", t)
    t = re.sub(r"&amp;", "&", t)
    t = re.sub(r"[ \t]+", " ", t)
    return clean_text(re.sub(r"\n\s*\n+", "\n\n", t).strip())
