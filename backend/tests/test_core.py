"""Unit tests that need no database or model."""

import networkx as nx

from scholargraph import graph as G
from scholargraph.analyzers import repo_score, static_checks, symbolic_check
from scholargraph.db import Equation, Theorem
from scholargraph.external import NetworkDenied, check_url, parse_arxiv_id
from scholargraph.harness.core import ToolContext, finalize_citations, list_skills, load_agents
from scholargraph.retrieval import rrf
from scholargraph.textutil import acronym_alias, chunk_pages, norm_for_match, normalize_name, verify_quote


def test_normalize_aliases_merge():
    assert normalize_name("Vision-Transformer") == normalize_name("vision transformers") == "vision transformer"
    assert normalize_name("Vision Transformer (ViT)") == "vision transformer"
    assert acronym_alias("Vision Transformer (ViT)") == "vit"


def test_quote_verification():
    text = norm_for_match("We propose the Trans-\nformer, a model architecture eschewing recurrence entirely.")
    assert verify_quote("the Transformer, a model architecture eschewing recurrence", text)
    assert not verify_quote("a convolutional model with recurrence and LSTMs everywhere", text)


def test_chunking_keeps_pages_and_sections():
    pages = ["Abstract\nWe study X.\n1 Introduction\nIntro text here.", "2 Method\nOur method is Y."]
    chunks = chunk_pages(pages)
    assert any(c.section.startswith("1 Introduction") and c.page == 1 for c in chunks)
    assert any(c.section.startswith("2 Method") and c.page == 2 for c in chunks)


def test_arxiv_parse():
    assert parse_arxiv_id("1706.03762") == "1706.03762"
    assert parse_arxiv_id("https://arxiv.org/abs/2401.10040v2") == "2401.10040"
    assert parse_arxiv_id("hello world") is None


def test_ssrf_guard():
    for bad in ("http://127.0.0.1/x", "http://localhost:8080", "file:///etc/passwd", "http://169.254.169.254/"):
        try:
            check_url(bad)
            raise AssertionError(f"{bad} should be blocked")
        except NetworkDenied:
            pass


def test_repo_score_formula():
    top = repo_score(id_in_readme=True, title_sim=1.0, owner_is_author=True, stars=9999, days_since_push=0)
    assert 0.99 <= top <= 1.0
    assert repo_score(id_in_readme=False, title_sim=0, owner_is_author=False, stars=0, days_since_push=None) == 0


def test_rrf():
    fused = rrf([["a", "b", "c"], ["c", "a"]])
    assert fused[0][0] == "a"


def test_graph_queries():
    g = nx.MultiDiGraph()
    g.add_node("paper:1", type="paper", label="P1")
    g.add_node("paper:2", type="paper", label="P2")
    for c in ("a", "b", "c"):
        g.add_node(f"concept:method:{c}", type="concept", kind="method", label=c.upper())
    g.add_edge("paper:1", "concept:method:a", relation="uses")
    g.add_edge("paper:1", "concept:method:b", relation="uses")
    g.add_edge("paper:2", "concept:method:b", relation="uses")
    g.add_edge("paper:2", "concept:method:c", relation="introduces")
    assert G.shortest_path(g, "concept:method:a", "concept:method:c") == [
        "concept:method:a", "paper:1", "concept:method:b", "paper:2", "concept:method:c"]
    sim = G.similar_papers(g, "paper:1")
    assert sim[0]["id"] == "paper:2" and sim[0]["jaccard"] > 0
    cy = G.to_cytoscape(g)
    assert cy["stats"]["nodes"] == 5 and cy["stats"]["edges"] == 4
    assert "graphml" in G.to_graphml(g)


def test_citation_guard_drops_unknown_chunks():
    ctx = ToolContext(db_factory=lambda: None, workspace_id="w", user_id=None)
    good, bad = "a" * 32, "b" * 32
    ctx.citations[good] = {"paper_id": "p", "paper_title": "T", "section": "1", "page": 2, "quote": "q"}
    text, cites = finalize_citations(ctx, f"Claim one [chunk:{good}]. Claim two [chunk:{bad}].")
    assert "[C1]" in text and bad not in text and len(cites) == 1


def test_math_static_and_symbolic():
    eqs = [Equation(label="1", latex="y = a x + b", role="definition", symbols=[{"symbol": "a", "meaning": "slope"}],
                    depends_on=[]),
           Equation(label="2", latex="z = y^2", role="derived", symbols=[{"symbol": "a", "meaning": "learning rate"}],
                    depends_on=["9"])]
    st = static_checks(eqs, [Theorem(label="T1", statement="s", assumptions=[])])
    assert "a" in st["overloaded_symbols"]
    assert st["dangling_dependencies"][0]["missing"] == ["9"]
    sym = symbolic_check([{"label": "1", "latex": "x + x = 2 x"}])
    assert sym[0].get("parsed") is True and sym[0].get("identity_holds") is True


def test_agents_and_skills_load():
    agents = load_agents()
    assert {"lead", "librarian", "mathematician", "novelty", "reviewer", "repo_scout", "lit_reviewer",
            "builder"} <= set(agents)
    assert "review-neurips" in list_skills() and "math-audit" in list_skills()


def test_clean_text_strips_nul():
    from scholargraph.textutil import clean_text

    assert clean_text("a\x00b\x07c\nd\te") == "abc\nd\te"


def test_citation_groups_and_bare_ids_are_normalized():
    ctx = ToolContext(db_factory=lambda: None, workspace_id="w", user_id=None)
    a, b, z = "a" * 32, "b" * 32, "c" * 32
    for cid in (a, b):
        ctx.citations[cid] = {"paper_id": "p", "paper_title": "T", "section": "1", "page": 1, "quote": "q"}
    text, cites = finalize_citations(ctx, f"One [chunk:{a}, chunk:{b}]. Two [chunk:{a}; {z}]. Three chunk:{b}.")
    assert "chunk:" not in text and z not in text
    assert text == "One [C1][C2]. Two [C1]. Three [C2]."
    assert [c["marker"] for c in cites] == ["C1", "C2"]
