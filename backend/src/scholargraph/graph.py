"""Semantic graph layer: a typed NetworkX multigraph rebuilt from the warehouse (cached per workspace)."""

from __future__ import annotations

import threading
import time

import networkx as nx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import Claim, Concept, ConceptRelation, Equation, Paper, PaperConcept, Repository, Result

_cache: dict[str, tuple[float, nx.MultiDiGraph]] = {}
_lock = threading.Lock()
TTL = 120.0


def invalidate(workspace_id: str) -> None:
    with _lock:
        _cache.pop(workspace_id, None)


def build_graph(db: Session, workspace_id: str) -> nx.MultiDiGraph:
    with _lock:
        hit = _cache.get(workspace_id)
        if hit and time.time() - hit[0] < TTL:
            return hit[1]
    g = nx.MultiDiGraph()
    ws = workspace_id
    papers = db.scalars(select(Paper).where(Paper.workspace_id == ws, Paper.status == "ready")).all()
    for p in papers:
        g.add_node(f"paper:{p.id}", type="paper", label=p.title or "(untitled)", year=p.year, ref=p.id)
    for c in db.scalars(select(Concept).where(Concept.workspace_id == ws)).all():
        g.add_node(f"concept:{c.kind}:{c.id}", type="concept", kind=c.kind, label=c.canonical_name, ref=c.id,
                   certified=c.certified)
    cnode = {n.split(":")[-1]: n for n in g.nodes if n.startswith("concept:")}
    for pc in db.scalars(select(PaperConcept).where(PaperConcept.workspace_id == ws)).all():
        pn, cn = f"paper:{pc.paper_id}", cnode.get(pc.concept_id)
        if pn in g and cn:
            g.add_edge(pn, cn, relation=pc.role, paper=pc.paper_id)
    linked: set[tuple[str, str]] = {(u, v) for u, v in g.edges()}
    for res in db.scalars(select(Result).where(Result.workspace_id == ws)).all():
        pn = f"paper:{res.paper_id}"
        for cid, rel in ((res.method_concept_id, "reports_method"), (res.dataset_concept_id, "evaluates_on"),
                         (res.metric_concept_id, "measured_by")):
            cn = cnode.get(cid or "")
            if pn in g and cn and (pn, cn) not in linked:
                g.add_edge(pn, cn, relation=rel, paper=res.paper_id)
                linked.add((pn, cn))
    for r in db.scalars(select(ConceptRelation).where(ConceptRelation.workspace_id == ws)).all():
        a, b = cnode.get(r.src_id), cnode.get(r.dst_id)
        if a and b:
            g.add_edge(a, b, relation=r.relation, paper=r.paper_id, evidence=r.evidence)
    for cl in db.scalars(select(Claim).where(Claim.workspace_id == ws, Claim.verified.is_(True))).all():
        n = f"claim:{cl.id}"
        g.add_node(n, type="claim", kind=cl.kind, label=cl.text[:120], ref=cl.id, page=cl.page)
        g.add_edge(f"paper:{cl.paper_id}", n, relation="has_claim")
    for eq in db.scalars(select(Equation).where(Equation.workspace_id == ws)).all():
        n = f"equation:{eq.id}"
        g.add_node(n, type="equation", label=f"Eq. {eq.label}" if eq.label else (eq.description or "Equation")[:40],
                   latex=eq.latex,
                   ref=eq.id, role=eq.role)
        g.add_edge(f"paper:{eq.paper_id}", n, relation="has_equation")
    eq_by_label: dict[tuple[str, str], str] = {}
    for eq in db.scalars(select(Equation).where(Equation.workspace_id == ws)).all():
        eq_by_label[(eq.paper_id, eq.label)] = f"equation:{eq.id}"
    for eq in db.scalars(select(Equation).where(Equation.workspace_id == ws)).all():
        for dep in eq.depends_on or []:
            tgt = eq_by_label.get((eq.paper_id, str(dep)))
            if tgt:
                g.add_edge(f"equation:{eq.id}", tgt, relation="depends_on")
    for rp in db.scalars(select(Repository).where(Repository.workspace_id == ws)).all():
        n = f"repo:{rp.id}"
        g.add_node(n, type="repo", label=rp.url.replace("https://github.com/", ""), url=rp.url, ref=rp.id,
                   score=rp.score)
        g.add_edge(n, f"paper:{rp.paper_id}", relation="implements")
    g.remove_nodes_from([n for n in list(g.nodes) if "type" not in g.nodes[n]])
    with _lock:
        _cache[workspace_id] = (time.time(), g)
    return g


def communities(g: nx.MultiDiGraph) -> dict[str, int]:
    ug = nx.Graph()
    for u, v in g.edges():
        if ug.has_edge(u, v):
            ug[u][v]["weight"] += 1
        else:
            ug.add_edge(u, v, weight=1)
    if ug.number_of_edges() == 0:
        return {}
    comms = nx.community.louvain_communities(ug, weight="weight", seed=7)
    return {n: i for i, c in enumerate(comms) for n in c}


def to_cytoscape(g: nx.MultiDiGraph, types: set[str] | None = None, limit: int = 3000) -> dict:
    comm = communities(g)
    keep = [n for n, d in g.nodes(data=True) if not types or d.get("type") in types][:limit]
    keep_set = set(keep)
    nodes = [{"data": {"id": n, **{k: v for k, v in g.nodes[n].items() if isinstance(v, (str, int, float, bool))},
                       "community": comm.get(n)}} for n in keep]
    edges = [{"data": {"id": f"e{i}", "source": u, "target": v, "relation": d.get("relation", "")}}
             for i, (u, v, d) in enumerate(g.edges(data=True)) if u in keep_set and v in keep_set]
    return {"elements": {"nodes": nodes, "edges": edges},
            "stats": {"nodes": len(nodes), "edges": len(edges), "communities": len(set(comm.values()))}}


def neighbourhood(g: nx.MultiDiGraph, node: str, depth: int = 1, limit: int = 60) -> dict:
    if node not in g:
        return {"error": f"unknown node {node}"}
    ug = g.to_undirected(as_view=True)
    nodes = nx.single_source_shortest_path_length(ug, node, cutoff=depth)
    out = []
    for n in list(nodes)[:limit]:
        d = g.nodes[n]
        rels = [g.get_edge_data(node, n) or g.get_edge_data(n, node) or {}]
        rel = next(iter(rels[0].values()), {}).get("relation") if rels[0] else None
        out.append({"id": n, "type": d.get("type"), "label": d.get("label"), "relation_to_center": rel})
    return {"center": node, "nodes": out}


def shortest_path(g: nx.MultiDiGraph, src: str, dst: str) -> list[str]:
    ug = g.to_undirected(as_view=True)
    try:
        return nx.shortest_path(ug, src, dst)
    except (nx.NetworkXNoPath, nx.NodeNotFound):
        return []


def find_node(g: nx.MultiDiGraph, label: str) -> str | None:
    from rapidfuzz import fuzz, process

    if label in g:
        return label
    choices = {n: str(d.get("label", "")) for n, d in g.nodes(data=True)}
    best = process.extractOne(label, choices, scorer=fuzz.WRatio)
    return best[2] if best and best[1] >= 70 else None


def similar_papers(g: nx.MultiDiGraph, paper_node: str, k: int = 5) -> list[dict]:
    """Weighted Jaccard over shared concepts by role."""
    def cset(p: str) -> set[str]:
        return {f"{v}" for _, v, d in g.out_edges(p, data=True) if v.startswith("concept:")}

    base = cset(paper_node)
    scores = []
    for n, d in g.nodes(data=True):
        if d.get("type") == "paper" and n != paper_node:
            other = cset(n)
            if base and other:
                j = len(base & other) / len(base | other)
                if j > 0:
                    scores.append({"id": n, "label": d.get("label"), "year": d.get("year"), "jaccard": round(j, 3)})
    return sorted(scores, key=lambda x: -x["jaccard"])[:k]


def centrality(g: nx.MultiDiGraph, kind: str = "concept", k: int = 15) -> list[dict]:
    if g.number_of_nodes() == 0:
        return []
    dc = nx.degree_centrality(g)
    items = [(n, s) for n, s in dc.items() if g.nodes[n].get("type") == kind]
    return [{"id": n, "label": g.nodes[n].get("label"), "score": round(s, 4)}
            for n, s in sorted(items, key=lambda x: -x[1])[:k]]


def structural_holes(db: Session, workspace_id: str, limit: int = 20) -> list[dict]:
    """Task x dataset (or method x dataset) cells that no paper covers -> candidate gaps."""
    rows = db.scalars(select(Result).where(Result.workspace_id == workspace_id)).all()
    methods = {r.method for r in rows if r.is_proposed}
    datasets = {r.dataset for r in rows}
    covered = {(r.method, r.dataset) for r in rows}
    holes = [{"method": m, "dataset": d} for m in sorted(methods) for d in sorted(datasets)
             if (m, d) not in covered]
    return holes[:limit]


def to_graphml(g: nx.MultiDiGraph) -> str:
    h = nx.MultiDiGraph()
    for n, d in g.nodes(data=True):
        h.add_node(n, **{k: str(v) for k, v in d.items() if v is not None})
    for u, v, d in g.edges(data=True):
        h.add_edge(u, v, **{k: str(val) for k, val in d.items() if val is not None})
    return "\n".join(nx.generate_graphml(h))


def to_jsonld(g: nx.MultiDiGraph) -> dict:
    base = "https://scholargraph.dev/ontology#"
    items = []
    for n, d in g.nodes(data=True):
        node = {"@id": f"sg:{n}", "@type": f"sg:{str(d.get('type', 'Thing')).capitalize()}", "rdfs:label": d.get("label")}
        for _, v, ed in g.out_edges(n, data=True):
            node.setdefault(f"sg:{ed.get('relation', 'related')}", []).append({"@id": f"sg:{v}"})
        items.append(node)
    return {"@context": {"sg": base, "rdfs": "http://www.w3.org/2000/01/rdf-schema#"}, "@graph": items}
