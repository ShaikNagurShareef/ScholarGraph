"""Generate the README architecture figures (pure SVG, no dependencies).

    python docs/architecture/build_figures.py
"""

from __future__ import annotations

from html import escape
from pathlib import Path

OUT = Path(__file__).resolve().parent
FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"

TONES = {
    "blue": ("#2447D6", "#EEF3FF", "#C7D4FB"),
    "violet": ("#6E4FF0", "#F5F3FF", "#DDD6FE"),
    "sky": ("#0B8ACF", "#F0F9FF", "#B9E6FE"),
    "pink": ("#C11574", "#FDF2FA", "#FBCFE8"),
    "green": ("#079455", "#ECFDF3", "#ABEFC6"),
    "amber": ("#DC6803", "#FFFAEB", "#FEDF89"),
    "gray": ("#475467", "#F8F9FB", "#E4E7EC"),
}
INK, MUTED, LINE = "#101828", "#475467", "#98A2B3"


class SVG:
    def __init__(self, w: int, h: int):
        self.w, self.h = w, h
        self.parts: list[str] = []

    def add(self, s: str) -> None:
        self.parts.append(s)

    def text(self, x, y, s, size=13, weight=400, fill=INK, anchor="start", spacing=0.0):
        ls = f' letter-spacing="{spacing}"' if spacing else ""
        self.add(f'<text x="{x}" y="{y}" font-size="{size}" font-weight="{weight}" fill="{fill}" '
                 f'text-anchor="{anchor}"{ls}>{escape(s)}</text>')

    def panel(self, x, y, w, h, label, tone, num=None, note=None):
        acc, bg, light = TONES[tone]
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="16" fill="{bg}" stroke="{light}" stroke-width="1.2"/>')
        lx = x + 20
        if num is not None:
            self.add(f'<circle cx="{x + 30}" cy="{y + 24}" r="11" fill="{acc}"/>')
            self.text(x + 30, y + 28.5, str(num), 12, 700, "#fff", "middle")
            lx = x + 50
        self.text(lx, y + 29, label.upper(), 12, 700, acc, spacing=0.6)
        if note:
            self.text(x + w - 20, y + 29, note, 12, 500, MUTED, "end")

    def card(self, x, y, w, h, title, lines=(), tone="gray", center=False, title_size=14):
        acc, bg, light = TONES[tone]
        self.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="#FFFFFF" stroke="{light}" stroke-width="1.2" filter="url(#sh)"/>')
        self.add(f'<rect x="{x + 1}" y="{y + 12}" width="3.5" height="{h - 24}" rx="1.75" fill="{acc}"/>')
        n = 1 + len(lines)
        block = title_size + 4 + (len(lines) * 16)
        ty = y + (h - block) / 2 + title_size - 1
        tx, anchor = (x + w / 2, "middle") if center else (x + 18, "start")
        self.text(tx, ty, title, title_size, 650, INK, anchor)
        for i, ln in enumerate(lines):
            self.text(tx, ty + 19 + i * 16, ln, 12, 400, MUTED, anchor)
        _ = n

    def db(self, x, y, w, h, title, lines=(), tone="green"):
        acc, bg, light = TONES[tone]
        e = 9
        self.add(f'<path d="M{x},{y + e} a{w / 2},{e} 0 0,1 {w},0 v{h - 2 * e} a{w / 2},{e} 0 0,1 {-w},0 z" '
                 f'fill="#FFFFFF" stroke="{acc}" stroke-width="1.3" filter="url(#sh)"/>')
        self.add(f'<path d="M{x},{y + e} a{w / 2},{e} 0 0,0 {w},0" fill="none" stroke="{acc}" stroke-width="1.3"/>')
        block = 18 + len(lines) * 16
        ty = y + e + (h - e - block) / 2 + 14
        self.text(x + w / 2, ty, title, 14, 650, INK, "middle")
        for i, ln in enumerate(lines):
            self.text(x + w / 2, ty + 19 + i * 16, ln, 12, 400, MUTED, "middle")

    def diamond(self, cx, cy, hw, hh, title, tone="violet"):
        acc, bg, light = TONES[tone]
        self.add(f'<path d="M{cx},{cy - hh} L{cx + hw},{cy} L{cx},{cy + hh} L{cx - hw},{cy} Z" fill="#FFFFFF" '
                 f'stroke="{acc}" stroke-width="1.4" filter="url(#sh)"/>')
        self.text(cx, cy + 5, title, 13.5, 650, INK, "middle")

    def arrow(self, pts, color=LINE, dashed=False, label=None, lpos=None, width=1.6):
        d = "M" + " L".join(f"{x},{y}" for x, y in pts)
        dash = ' stroke-dasharray="6 5"' if dashed else ""
        mid = "ab" if color == "#2447D6" else "ag"
        self.add(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{width}"{dash} '
                 f'stroke-linejoin="round" marker-end="url(#{mid})"/>')
        if label:
            lx, ly = lpos or pts[len(pts) // 2]
            wlab = 7.0 * len(label) + 16
            self.add(f'<rect x="{lx - wlab / 2}" y="{ly - 11}" width="{wlab}" height="22" rx="11" fill="#FFFFFF" stroke="#E4E7EC"/>')
            self.text(lx, ly + 4, label, 11.5, 600, MUTED, "middle")

    def render(self, title: str, subtitle: str) -> str:
        head = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{self.w}" height="{self.h}" viewBox="0 0 {self.w} {self.h}" font-family="{FONT}">
<defs>
  <filter id="sh" x="-5%" y="-10%" width="110%" height="130%"><feDropShadow dx="0" dy="1" stdDeviation="1.2" flood-color="#101828" flood-opacity="0.07"/></filter>
  <marker id="ag" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{LINE}"/></marker>
  <marker id="ab" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#2447D6"/></marker>
</defs>
<rect width="{self.w}" height="{self.h}" rx="20" fill="#FFFFFF"/>
<rect x="0.5" y="0.5" width="{self.w - 1}" height="{self.h - 1}" rx="20" fill="none" stroke="#E4E7EC"/>
'''
        t = (f'<text x="32" y="50" font-size="24" font-weight="700" fill="{INK}" letter-spacing="-0.3">{escape(title)}</text>'
             f'<text x="32" y="74" font-size="14" fill="{MUTED}">{escape(subtitle)}</text>')
        return head + t + "\n".join(self.parts) + "\n</svg>\n"


# ====================================================================== harness architecture
def harness() -> str:
    s = SVG(1600, 1090)
    BLUE = "#2447D6"

    # 1 interfaces
    s.panel(32, 100, 1536, 104, "Interfaces", "blue", 1, "one API and tool registry behind every surface")
    for x, (t, l) in zip((240, 650, 1060), [("Web app", "Next.js 15 · Vercel · SSE client"),
                                            ("sg CLI", "ingest · ask · review · litreview"),
                                            ("REST integrations", "workspace-scoped API keys")]):
        s.card(x, 136, 300, 54, t, [l], "blue")

    s.arrow([(800, 204), (800, 228)], BLUE)

    # 2 api & governance
    s.panel(32, 230, 1536, 116, "API & governance — FastAPI on Vercel Python", "gray", 2)
    items = [("Authentication", "JWT · argon2 · API keys"), ("Tenancy & RBAC", "org → workspace → role"),
             ("Rate limits", "request IDs · JSON logs"), ("Audit log", "every mutation: who, what, when"),
             ("Admin console", "cross-tenant stats & audit")]
    for i, (t, l) in enumerate(items):
        s.card(56 + i * 298, 268, 282, 58, t, [l], "gray")

    s.arrow([(404, 346), (404, 384)], BLUE, label="live", lpos=(404, 365))
    s.arrow([(1196, 346), (1196, 384)], BLUE, label="async jobs", lpos=(1196, 365))

    # 3a live path — agent harness
    s.panel(32, 386, 744, 352, "Live path — agent harness", "violet", 3)
    s.card(56, 424, 696, 44, "POST /ask  ·  Server-Sent Events stream of every agent step", [], "violet", True, 13.5)
    grid = [
        ("Agent loop", ["structured Step", "turn & tool budgets"]),
        ("Tool registry", ["15 typed tools", "read · write · network"]),
        ("Hooks & permissions", ["budget guard", "auto · ask · readonly"]),
        ("Subagents", ["7 specialists", "defined in markdown"]),
        ("Skills", ["venue review forms", "math-audit · style"]),
        ("Context & memory", ["RESEARCH.md memory", "clipping · compaction"]),
        ("Citation guard", ["retrieved chunks only", "+ cite_check pass"]),
        ("Model router", ["lead tier vs fast tier", "per agent definition"]),
    ]
    for i, (t, ls) in enumerate(grid):
        r, c = divmod(i, 4)
        s.card(56 + c * 177, 482 + r * 90, 165, 78, t, ls, "violet")
    s.card(56, 666, 696, 50, "Session log — append-only", ["every start · step · tool call · answer · token count → agent activity & admin audit"], "violet")

    # 3b background path
    s.panel(824, 386, 744, 352, "Background path — jobs & pipelines", "pink", 4)
    s.card(848, 424, 300, 60, "Job queue", ["Postgres · SKIP LOCKED · retries · dead-letter"], "sky")
    s.card(1196, 424, 348, 60, "Workers", ["threads (Docker) or serverless drain · UI nudge + cron"], "sky")
    s.arrow([(1148, 454), (1194, 454)])
    s.text(848, 512, "INGESTION", 11, 700, TONES["pink"][0], spacing=0.6)
    steps = [("Resolve & parse", ["arXiv · DOI · URL · PDF", "page-aware chunks"]),
             ("Extract", ["Pass A · knowledge", "Pass B · math"]),
             ("Verify & merge", ["quote matching", "alias canonicalization"]),
             ("Index & annotate", ["768-d embeddings", "PDF highlights"])]
    for i, (t, ls) in enumerate(steps):
        x = 848 + i * 176
        s.card(x, 522, 162, 78, t, ls, "pink")
        if i:
            s.arrow([(x - 14, 561), (x - 2, 561)])
    s.text(848, 628, "ANALYZERS — STORED, REPRODUCIBLE REPORTS", 11, 700, TONES["pink"][0], spacing=0.6)
    for i, (t, l) in enumerate([("Math audit", "SymPy + audit"), ("Novelty", "prior-art verdict"),
                                ("Peer review", "4 personas"), ("Repo scout", "code map"),
                                ("Lit review", "taxonomy · gaps"), ("Build-on", "experiments")]):
        s.card(848 + i * 117, 638, 108, 76, t, [l], "pink", True, 13)
    s.arrow([(776, 454), (846, 454)], dashed=True, label="enqueue", lpos=(800, 432))

    s.arrow([(404, 738), (404, 776)], BLUE)
    s.arrow([(1196, 738), (1196, 776)], BLUE)

    # 5 knowledge layer
    s.panel(32, 778, 1536, 140, "Knowledge layer — one system of record", "green", 5)
    s.db(56, 816, 360, 86, "Warehouse — Neon Postgres", ["papers · chunks · concepts · claims · equations", "results · repos · analyses · sessions · jobs"])
    s.card(434, 816, 360, 86, "Hybrid retrieval", ["tsvector rank + pgvector HNSW", "reciprocal-rank fusion"], "green")
    s.card(812, 816, 360, 86, "Semantic graph", ["NetworkX multigraph · Louvain", "paths · centrality · GraphML / JSON-LD"], "green")
    s.card(1190, 816, 354, 86, "PDF annotations", ["located highlights + explanations", "annotated PDF export"], "green")

    # 6 models + 7 external (fed by both paths via side rails)
    s.panel(32, 950, 744, 116, "Models — pluggable provider", "amber", 6, "token bucket · retries · metering")
    for i, (t, l) in enumerate([("gemini-3.8-flash", "lead · extraction · analysis"),
                                ("gemini-3.5-flash-lite", "helpers · checks · notes"),
                                ("gemini-embedding-001", "768-d vectors")]):
        s.card(56 + i * 233, 988, 221, 60, t, [l], "amber", False, 13.5)
    s.panel(824, 950, 744, 116, "External sources", "gray", 7, "SSRF-guarded · cached · backoff")
    for i, t in enumerate(["arXiv", "OpenAlex", "Semantic Scholar", "GitHub", "Hugging Face"]):
        s.card(848 + i * 140, 994, 132, 48, t, [], "gray", True, 12.5)
    s.arrow([(32, 600), (16, 600), (16, 1008), (30, 1008)])
    s.arrow([(1568, 600), (1584, 600), (1584, 1008), (1570, 1008)])
    return s.render("ScholarGraph · Harness architecture",
                    "Request → governance → live agents or background pipelines → one warehouse and graph · every step audited")


# ====================================================================== agentic architecture
def agentic() -> str:
    s = SVG(1600, 1110)
    BLUE = "#2447D6"

    # input column
    s.text(32, 116, "REQUEST", 11, 700, TONES["blue"][0], spacing=0.6)
    s.card(32, 128, 268, 58, "Researcher question", ["optional paper scope"], "blue")
    s.arrow([(166, 186), (166, 210)], BLUE)
    s.card(32, 212, 268, 70, "POST /ask", ["authenticated · rate-limited", "audited · SSE stream"], "blue")
    s.arrow([(166, 282), (166, 306)], BLUE)
    s.card(32, 308, 268, 104, "Assemble context", ["agent prompt (markdown)", "RESEARCH.md project memory", "skills index · tool JSON schemas"], "violet")
    s.arrow([(300, 360), (318, 360), (318, 182), (358, 182)], BLUE)

    # loop panel
    s.panel(332, 100, 612, 520, "Lead agent loop", "violet", 1, "≤ max turns · tool budget")
    s.card(360, 144, 250, 76, "Model call → Step", ["thought · tool_calls[]", "final_answer (schema-validated)"], "violet")
    s.diamond(790, 182, 92, 42, "Final answer?")
    s.arrow([(610, 182), (696, 182)])
    s.arrow([(790, 224), (790, 262)], label="no · tool calls", lpos=(790, 243))
    s.card(676, 264, 228, 80, "Pre-tool hooks", ["budget guard", "permission: auto · ask · readonly"], "amber")
    s.arrow([(735, 344), (735, 378)])
    s.arrow([(845, 344), (845, 378)])
    s.card(676, 380, 110, 70, "Read tools", ["in parallel"], "sky", True, 13.5)
    s.card(794, 380, 110, 70, "Write tools", ["in order"], "sky", True, 13.5)
    s.arrow([(731, 450), (731, 484)])
    s.arrow([(849, 450), (849, 484)])
    s.card(676, 486, 228, 74, "Post-tool hooks", ["provenance → session events (4)"], "amber")
    s.arrow([(676, 523), (612, 523)])
    s.card(360, 486, 250, 74, "Context manager", ["large results → handle + summary", "compaction of old turns"], "violet")
    s.arrow([(485, 486), (485, 222)])
    s.text(500, 352, "next turn", 12, 600, MUTED)

    # exit column
    s.text(976, 116, "ANSWER — ONLY WITH VERIFIED EVIDENCE", 11, 700, TONES["amber"][0], spacing=0.6)
    s.arrow([(882, 182), (974, 182)], BLUE, label="yes", lpos=(928, 182))
    s.card(976, 144, 270, 78, "Citation guard", ["drops chunk ids never retrieved", "renumbers as [C1] [C2] …"], "amber")
    s.arrow([(1246, 183), (1286, 183)], BLUE)
    s.card(1288, 144, 280, 78, "cite_check", ["fast model re-reads each cited chunk", "flags weak support"], "amber")
    s.arrow([(1428, 222), (1428, 258)], BLUE)
    s.card(1104, 260, 464, 78, "Research brief + evidence panel", ["streamed to the client · every citation → paper, section, page", "highlighted passage in the annotated PDF"], "blue")

    # governance note in exit column
    s.card(976, 364, 592, 92, "Why it is not a chatbot", ["structured steps instead of free-form chat · typed tools over a persistent graph",
                                                         "answers cannot cite what was not retrieved · every step is logged and auditable"], "gray")

    # tool registry
    s.panel(332, 652, 612, 236, "Typed tool registry", "sky", 2, "Pydantic → JSON schema")
    tools = [("Retrieval", ["search_chunks · get_paper", "get_claims · get_equations", "results_matrix · list_papers"]),
             ("Graph", ["graph_query:", "neighbourhood · path", "similar · central"]),
             ("Literature", ["search_literature", "OpenAlex · before-date", "prior-art queries"]),
             ("Knowledge ops", ["ingest · run_analysis", "get_analysis · remember", "load_skill · corpus_stats"])]
    for i, (t, ls) in enumerate(tools):
        r, c = divmod(i, 2)
        s.card(356 + c * 286, 690 + r * 92, 276, 84, t, ls, "sky")
    s.arrow([(790, 560), (790, 620), (790, 650)])
    s.text(800, 640, "invoke", 12, 600, MUTED)

    # delegate + subagents
    s.panel(976, 484, 592, 404, "Specialist subagents", "pink", 3, "fresh context · scoped tools")
    s.card(1000, 522, 544, 50, "delegate(agent, task)", ["lead-only tool · returns a report, not a transcript"], "pink")
    subs = [("Librarian", "expand corpus · ingest", "fast"), ("Mathematician", "equations · derivations", "lead"),
            ("Novelty assessor", "prior art · verdicts", "lead"), ("Reviewer", "venue form · weaknesses", "lead"),
            ("Repo scout", "code · repo map", "fast"), ("Lit reviewer", "taxonomy · gaps", "lead"),
            ("Builder", "experiment plans", "lead")]
    for i, (t, l, tier) in enumerate(subs):
        r, c = divmod(i, 2)
        x, y = 1000 + c * 276, 586 + r * 72
        s.card(x, y, 268, 62, t, [f"{l} · {tier} model"], "pink")
    s.arrow([(904, 415), (960, 415), (960, 547), (998, 547)], dashed=True, label="delegate", lpos=(960, 470))

    # shared state
    s.panel(32, 920, 1536, 166, "Shared state & audit", "green", 4)
    s.db(56, 960, 300, 100, "Warehouse + graph", ["claims · equations · results", "chunks · concepts"])
    s.db(380, 960, 260, 100, "Analyses", ["stored analyzer reports", "queued as jobs"])
    s.db(664, 960, 300, 100, "Session events", ["written by post-tool hooks", "append-only · tokens · timing · user"])
    s.card(988, 960, 556, 100, "Agent activity & admin audit", ["who ran which agent · every reasoning step and tool call",
                                                                "results preview · tokens · duration · status"], "green")
    s.arrow([(964, 1010), (986, 1010)])
    s.arrow([(420, 888), (420, 925), (300, 925), (300, 958)], label="read / write", lpos=(360, 925))
    s.arrow([(780, 888), (780, 925), (510, 925), (510, 958)], dashed=True, label="queue job", lpos=(645, 925))
    return s.render("ScholarGraph · Agentic architecture",
                    "How a research query is planned, executed with typed tools, delegated, verified and audited")


if __name__ == "__main__":
    (OUT / "harness.svg").write_text(harness())
    (OUT / "agentic.svg").write_text(agentic())
    print("wrote", OUT / "harness.svg", OUT / "agentic.svg")
