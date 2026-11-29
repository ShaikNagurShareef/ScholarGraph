"""External sources (arXiv, OpenAlex, Semantic Scholar, GitHub, Hugging Face) behind a guarded HTTP client.

The network guard blocks private/loopback addresses (SSRF) and applies backoff on 429/5xx.
"""

from __future__ import annotations

import ipaddress
import logging
import re
import socket
import time
import xml.etree.ElementTree as ET
from functools import lru_cache
from typing import Any
from urllib.parse import quote, urlparse

import httpx

from .config import get_settings

log = logging.getLogger("scholargraph.external")
UA = "ScholarGraph/0.1 (research harness)"
ARXIV_RE = re.compile(r"(?:arxiv\.org/(?:abs|pdf)/)?(\d{4}\.\d{4,5})(v\d+)?", re.I)
ARXIV_OLD_RE = re.compile(r"(?:arxiv\.org/(?:abs|pdf)/)?([a-z\-]+(?:\.[A-Z]{2})?/\d{7})(v\d+)?", re.I)
DOI_RE = re.compile(r"(10\.\d{4,9}/[^\s\"<>]+)", re.I)
GITHUB_RE = re.compile(r"https?://(?:www\.)?github\.com/([A-Za-z0-9_.\-]+)/([A-Za-z0-9_.\-]+)", re.I)


class NetworkDenied(Exception):
    pass


def check_url(url: str) -> None:
    p = urlparse(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise NetworkDenied(f"Blocked URL scheme/host: {url}")
    try:
        infos = socket.getaddrinfo(p.hostname, None)
    except socket.gaierror as e:
        raise NetworkDenied(f"Cannot resolve host {p.hostname}") from e
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise NetworkDenied(f"Blocked private address for {p.hostname}")


def http_get(url: str, *, headers: dict | None = None, params: dict | None = None, timeout: float = 30,
             max_bytes: int | None = None) -> httpx.Response:
    check_url(url)
    h = {"User-Agent": UA, **(headers or {})}
    last: Exception | None = None
    for attempt in range(4):
        try:
            with httpx.Client(follow_redirects=True, timeout=timeout) as c:
                r = c.get(url, headers=h, params=params)
            if r.status_code in (429, 500, 502, 503, 504):
                wait = float(r.headers.get("retry-after", 2 ** attempt * 2) or 2)
                time.sleep(min(wait, 30))
                last = RuntimeError(f"HTTP {r.status_code}")
                continue
            if max_bytes and len(r.content) > max_bytes:
                raise ValueError(f"Response too large (> {max_bytes} bytes)")
            return r
        except httpx.TransportError as e:
            last = e
            time.sleep(2 ** attempt)
    raise RuntimeError(f"GET {url} failed: {last}")


# ------------------------------------------------------------------ arXiv
def parse_arxiv_id(s: str) -> str | None:
    s = s.strip()
    m = ARXIV_RE.search(s)
    if m and (s.startswith(m.group(1)) or "arxiv" in s.lower()):
        return m.group(1)
    m = ARXIV_OLD_RE.search(s)
    if m and "arxiv" in s.lower():
        return m.group(1)
    return None


def arxiv_metadata(arxiv_id: str) -> dict[str, Any]:
    r = http_get("https://export.arxiv.org/api/query", params={"id_list": arxiv_id})
    ns = {"a": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}
    root = ET.fromstring(r.text)
    e = root.find("a:entry", ns)
    if e is None or e.find("a:title", ns) is None:
        return {}
    title = " ".join((e.findtext("a:title", "", ns) or "").split())
    pub = e.findtext("a:published", "", ns) or ""
    doi = e.findtext("arxiv:doi", None, ns)
    return {
        "title": title,
        "abstract": " ".join((e.findtext("a:summary", "", ns) or "").split()),
        "authors": [a.findtext("a:name", "", ns) for a in e.findall("a:author", ns)],
        "year": int(pub[:4]) if pub[:4].isdigit() else None,
        "published": pub[:10],
        "doi": doi,
        "venue": e.findtext("arxiv:journal_ref", None, ns) or "arXiv",
        "pdf_url": f"https://arxiv.org/pdf/{arxiv_id}",
        "url": f"https://arxiv.org/abs/{arxiv_id}",
    }


# ------------------------------------------------------------------ OpenAlex
def _oa_params(extra: dict | None = None) -> dict:
    p = dict(extra or {})
    if get_settings().contact_email:
        p["mailto"] = get_settings().contact_email
    return p


def _oa_abstract(inv: dict | None) -> str:
    if not inv:
        return ""
    pos = [(i, w) for w, idx in inv.items() for i in idx]
    return " ".join(w for _, w in sorted(pos))


def _oa_work(w: dict) -> dict:
    loc = w.get("best_oa_location") or {}
    return {
        "openalex_id": w.get("id"),
        "title": w.get("title") or w.get("display_name") or "",
        "year": w.get("publication_year"),
        "published": w.get("publication_date"),
        "doi": (w.get("doi") or "").replace("https://doi.org/", "") or None,
        "authors": [a["author"]["display_name"] for a in w.get("authorships", []) if a.get("author")],
        "venue": ((w.get("primary_location") or {}).get("source") or {}).get("display_name"),
        "abstract": _oa_abstract(w.get("abstract_inverted_index")),
        "pdf_url": loc.get("pdf_url"),
        "cited_by_count": w.get("cited_by_count", 0),
        "referenced_works": w.get("referenced_works", []),
    }


def openalex_by_doi(doi: str) -> dict[str, Any]:
    r = http_get(f"https://api.openalex.org/works/doi:{quote(doi)}", params=_oa_params())
    return _oa_work(r.json()) if r.status_code == 200 else {}


@lru_cache(maxsize=2048)
def _openalex_search_cached(query: str, before_year: int | None, limit: int) -> tuple:
    params = {"search": query, "per-page": str(limit)}
    if before_year:
        params["filter"] = f"to_publication_date:{before_year}-12-31"
    r = http_get("https://api.openalex.org/works", params=_oa_params(params))
    if r.status_code != 200:
        return ()
    return tuple(_oa_work(w) for w in r.json().get("results", []))


def openalex_search(query: str, *, before_year: int | None = None, limit: int = 8) -> list[dict]:
    try:
        return list(_openalex_search_cached(query, before_year, limit))
    except Exception as e:  # noqa: BLE001
        log.warning("openalex search failed: %s", e)
        return []


def semantic_scholar_search(query: str, limit: int = 8) -> list[dict]:
    h = {"x-api-key": get_settings().semantic_scholar_key} if get_settings().semantic_scholar_key else {}
    try:
        r = http_get("https://api.semanticscholar.org/graph/v1/paper/search", headers=h,
                     params={"query": query, "limit": limit, "fields": "title,year,abstract,externalIds,venue"})
        return r.json().get("data", []) if r.status_code == 200 else []
    except Exception as e:  # noqa: BLE001
        log.warning("s2 search failed: %s", e)
        return []


# ------------------------------------------------------------------ GitHub / HF
def _gh_headers() -> dict:
    h = {"Accept": "application/vnd.github+json"}
    if get_settings().github_token:
        h["Authorization"] = f"Bearer {get_settings().github_token}"
    return h


def github_repo(owner: str, name: str) -> dict | None:
    r = http_get(f"https://api.github.com/repos/{owner}/{name}", headers=_gh_headers())
    return r.json() if r.status_code == 200 else None


def github_readme(owner: str, name: str) -> str:
    r = http_get(f"https://api.github.com/repos/{owner}/{name}/readme",
                 headers={**_gh_headers(), "Accept": "application/vnd.github.raw"})
    return r.text[:60_000] if r.status_code == 200 else ""


def github_search(q: str, limit: int = 5) -> list[dict]:
    r = http_get("https://api.github.com/search/repositories", headers=_gh_headers(),
                 params={"q": q, "per_page": limit, "sort": "stars"})
    return r.json().get("items", []) if r.status_code == 200 else []


def github_tree(owner: str, name: str, branch: str) -> list[str]:
    r = http_get(f"https://api.github.com/repos/{owner}/{name}/git/trees/{branch}", headers=_gh_headers(),
                 params={"recursive": "1"})
    if r.status_code != 200:
        return []
    return [t["path"] for t in r.json().get("tree", []) if t.get("type") == "blob"][:3000]


def hf_paper_repos(arxiv_id: str) -> list[str]:
    urls: list[str] = []
    try:
        r = http_get(f"https://huggingface.co/api/papers/{arxiv_id}")
        if r.status_code == 200:
            j = r.json()
            if j.get("githubRepo"):
                urls.append(j["githubRepo"])
    except Exception as e:  # noqa: BLE001
        log.info("hf paper lookup failed: %s", e)
    return urls
