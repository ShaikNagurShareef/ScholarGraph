# ScholarGraph — Deep Research Harness Build Plan

Nov 29, 2026 · @Nagur Shareef Shaik

## Summary

ScholarGraph is an agent harness that turns an uploaded paper or link into a typed semantic graph, finds the code behind it, and runs specialist agents for literature review, math analysis, core-novelty assessment, peer review, and build-on planning. The harness induces and maintains the graph's ontology itself, so every analysis builds on the same certified, cited knowledge.

It commits to three outcomes:

1. **A cited literature review.** Every claim in the draft points to a paper and a section/page span, and a citation checker rejects unsupported ones.
2. **Per-paper math and novelty reports a reviewer would trust.** Equations, symbols, assumptions and derivation steps are audited; each contribution gets a verdict against the closest prior work.
3. **A runnable starting point.** For any paper or gap: the best repository, where the paper's equations live in its code, and an experiment plan to extend it.

Primary users: research engineers and PhD collaborators doing literature reviews, rebuttals, related-work sections and follow-up projects.

## Core idea: an auto-ontology for research

The harness builds and maintains its own research ontology over paper text, borrowing NVIDIA Auto Ontology's workflow (draft automatically, reconcile, trace, certify, check answerability) but not the product. Auto Ontology is dropped from the core: it is a semantic layer for text-to-SQL over enterprise databases, corpus-wide aggregation is a small slice of this workload, and it would add a second full stack (Next.js, FastAPI, ingestion service, NIM model roles) plus an export/merge/import sync loop.

| Auto Ontology idea | Research equivalent in the harness |
| --- | --- |
| Draft the ontology from database metadata | **Schema induction from the corpus:** a fixed core (Paper, Concept, Claim, Equation, Result, Repository) plus domain properties induced per corpus, e.g. "uses longitudinal priors" or "clinical-efficacy metric" for radiology report generation |
| Reconcile definitions across systems | **Concept reconciliation across papers:** merge aliases, split one name with two meanings, detect metric variants (e.g. two RadGraph F1 definitions) |
| Lineage | **Evidence on every node and edge:** paper, section, page and quote; every report links back to them |
| Certification by experts | **You certify** concepts, properties and merges; certified items are preferred in retrieval and survive re-induction |
| `check_answerable` | **Corpus coverage check** before an answer is written; low coverage triggers corpus expansion and is logged as a gap |
| Learn from corrections | **Corrections become rules:** alias rules and few-shot examples for future extraction |

Storage stays simple: a Postgres warehouse as the system of record and an in-process graph view for traversal. If a team later wants SQL question-answering over the warehouse, Auto Ontology can still be pointed at it as an optional add-on.

## Related work and positioning

Every analyzer has recent prior work, so the harness should reuse those systems as retrieval backends and baselines. It should compete only where they are weak: a persistent, certified graph per corpus, math auditing, and mapping papers to existing repos.

| Area | Representative work | What we take | Where we differ |
| --- | --- | --- | --- |
| Literature search and cited synthesis | [Asta (Ai2)](https://allenai.org/asta/resources): 225M+ paper graph and snippet search over MCP; [PaperQA2](https://github.com/Future-House/paper-qa): agentic RAG over full-text papers | Use Asta's corpus tool as a search backend; PaperQA2-style evidence gathering | Stateless per query vs. a persistent typed graph that all analyzers share |
| Structured paper knowledge graphs | ORKG ([LLM extraction study](https://arxiv.org/pdf/2401.10040)): property-value contribution comparisons; [Scientific Contribution Graph](https://arxiv.org/html/2605.15011): contributions + prerequisite edges at scale | Contribution and comparison data model; prerequisite edges | Built on demand for *your* corpus, with certification and induced domain properties |
| Schema induction | [AutoSchemaKG](https://arxiv.org/abs/2505.23628): LLM triple extraction + schema induction with no predefined schema | Induction method for domain properties | Scientific text, a fixed core T-box, and human certification on top |
| Novelty | [OpenNovelty](https://arxiv.org/abs/2601.01576), [NoveltyAgent](https://arxiv.org/html/2603.20884v1); [NovBench](https://arxiv.org/html/2604.11543) shows models still judge novelty poorly | Point-wise decomposition, query expansion | Prior art drawn from the graph as well as search; verdicts calibrated on your domains |
| Peer review | [Agentic Reviewer](http://paperreview.ai) (Stanford); [ReviewerToo](https://arxiv.org/pdf/2510.08867): literature, reviewer, author and meta-reviewer agents | Persona panel, literature-grounded review | Review also reads the math and novelty reports and the repo status |
| Paper to code | [PaperCoder](https://arxiv.org/html/2504.17192v5), [HiRAS](https://arxiv.org/html/2604.17745v2): generate repositories from papers | Planning to analysis to coding stages | Maps a paper onto an *existing* repo (which file implements Eq. 4) before generating anything |
| Math auditing | No strong dedicated derivation auditor found in searches | — | Open space; the most distinctive analyzer |

Potential paper: schema induction plus certification for scientific corpora, evaluated on radiology report generation and oculomics.

## Harness architecture

The harness is a Claude-style agent runtime: one lead agent plans and delegates to specialist subagents, each with a fresh context and a scoped tool set, while hooks, permissions and sessions wrap every tool call.

&#91;embedded content: harness architecture · 5 layers\]

Requests enter through any interface, the lead agent delegates to subagents, and all tools read and write one warehouse through the ontology engine.

| Component | Responsibility | Design notes |
| --- | --- | --- |
| Agent loop | Call model with tools, run tool calls, append results, stop on `end_turn` or turn limit | Read-only tools run in parallel; writes run in order. Caps on turns and total tool calls |
| Tool registry | Typed tools (Pydantic input models → JSON Schema), tagged `read` / `write` / `network` / `clone` | One registry feeds the agent loop, the MCP server and the API, so tools are defined once |
| Subagents | Markdown files with frontmatter: `name`, `description`, `tools`, `model` | Spawned by a `delegate(agent, task)` tool; return a report, not their transcript |
| Skills | `skills/<name>/SKILL.md` playbooks (venue review forms, math audit checklist, related-work style) | Progressive disclosure: names + one-liners in the system prompt, full text via `load_skill` |
| Hooks | `session_start`, `pre_tool_use` (allow / deny / rewrite), `post_tool_use`, `turn_end`, `stop` | Built-ins: budget guard, provenance logger, citation guard, network allow-list |
| Permissions | Modes `auto`, `ask`, `readonly` per tool category | Cloning repos and outbound requests need approval in `ask` mode; never execute cloned code by default |
| Sessions | Append-only JSONL event log per session in the workspace | Resume, replay and audit any run; every report links to the session that produced it |
| Context management | Tool results over \~12k characters saved to the workspace and returned as a handle + summary | Compaction of old turns with the fast model past a token threshold; paper text sent once with prompt caching |
| Project memory | `RESEARCH.md` in the workspace: topic, inclusion criteria, venues, notation conventions | Loaded into every agent's system prompt; `remember` tool appends to it |
| Models | Lead + deep analysis on Claude Opus; extraction helpers, query generation and compaction on Claude Haiku | Provider adapter also speaks OpenAI-compatible APIs (NVIDIA NIM, vLLM) for self-hosted models |

**Subagent roster**

| Subagent | Job | Key tools |
| --- | --- | --- |
| Librarian | Resolve inputs, ingest papers, expand the corpus by citation and search | `ingest`, `search_literature`, `expand_citations` |
| Mathematician | Equation inventory, symbol table, derivation audit, symbolic checks | `get_equations`, `symbolic_check`, `get_section` |
| Novelty assessor | Decompose contributions, retrieve prior art, judge each delta | `decompose_contributions`, `prior_art_search`, `graph_query` |
| Reviewer | Venue-style reviews from several personas plus a meta-review | `load_skill`, `get_claims`, math + novelty reports |
| Repo scout | Find, rank and map repositories to the paper | `find_repos`, `clone_repo`, `align_paper_to_code` |
| Lit reviewer | Corpus synthesis: taxonomy, results tables, timeline, gaps | `graph_query`, `corpus_query`, `results_matrix`, `cite_check` |
| Builder | Turn gaps + repos into concrete experiment plans | `find_gaps`, repo map, `propose_experiment` |

## Research knowledge model

One research ontology (the T-box) defines the classes and relations; the warehouse stores instances with one table per class and one bridge table per many-to-many relation, so the same structure is queryable by SQL, by the graph, and by the ontology engine.

**Classes**

| Class | What it holds | Key relations |
| --- | --- | --- |
| Paper | Title, authors, year, venue, DOI/arXiv ID, abstract, TL;DR, problem statement | cites Paper, has Claim/Equation/Theorem/Result, implemented\_by Repository |
| Concept | Typed: task, method, model, dataset, metric, theory, tool | is\_a, part\_of, variant\_of, uses, improves\_on, alternative\_to |
| Claim | Contribution, empirical, theoretical, methodological, limitation; evidence span | supports / contradicts Claim, about Concept |
| Equation | LaTeX, label, role (definition, objective, update rule, bound, assumption, derived), symbols | depends\_on Equation, defines Symbol, implemented\_in CodeLocation |
| Theorem | Theorem / lemma / proposition / corollary, assumptions, proof sketch | uses Equation, assumes Assumption |
| Result | Method × dataset × metric × value, setting, proposed-or-baseline flag | measured\_on Concept(dataset), with Concept(metric) |
| Repository | URL, stars, license, last push, official flag, match score | implements Paper, contains CodeLocation |
| Analysis | Math, novelty, review, lit-review or build-on report (JSON + markdown) | about Paper or corpus, produced\_by Session |

**Warehouse tables (Postgres schema `research`)**

| Table | Grain | Notes |
| --- | --- | --- |
| `papers` | one row per paper | natural keys `doi`, `arxiv_id` unique |
| `authors`, `paper_authors` | author; author × paper with position | classic bridge table |
| `concepts`, `concept_aliases` | canonical concept; alias → concept | unique `(kind, canonical_name)` |
| `paper_concepts` | paper × concept × role (introduces, uses, evaluates\_on, compares\_to, extends, critiques) | role column gives distinct relationship types |
| `concept_relations` | concept × concept × relation, with source paper and evidence | typed edges between concepts |
| `claims` | one claim with section, page, evidence quote, confidence |  |
| `equations`, `equation_symbols`, `equation_dependencies` | equation; symbol meaning; equation → equation | dependency DAG lives here |
| `theorems` | one formal statement |  |
| `results` | one reported number | FKs to method, dataset and metric concepts — the core of comparison tables |
| `citations` | citing paper × cited work with context and intent | `cited_paper_id` nullable until resolved |
| `repositories`, `paper_repositories`, `code_locations` | repo; paper × repo relation; file/symbol mapped to an equation or concept |  |
| `analyses` | one stored report | text-heavy; not part of the ontology |
| `chunks` | section-level text with page numbers | for grounding and BM25 retrieval |

Extraction writes only through a repository layer that canonicalizes names (normalized string + alias table, LLM adjudication for near-duplicates), so "ViT", "Vision Transformer" and "vision-transformer" become one concept.

## Ingestion and extraction pipeline

Each paper passes through seven steps; the two model passes share one cached copy of the paper text, so a second pass costs a fraction of the first.

1. **Resolve the input.** Local PDF, arXiv ID or URL, DOI, OpenReview link, or generic web page. arXiv/DOI inputs pull metadata from arXiv, OpenAlex and Semantic Scholar before downloading the PDF.
2. **Parse.** PyMuPDF for text with page numbers; GROBID (optional container) for header, sections and a structured reference list; a LaTeX-source path for arXiv papers, which gives exact equations instead of OCR'd ones. Fallback: Nougat/Marker-style OCR for scanned PDFs.
3. **Segment and chunk.** Sections, captions, display equations with their numbers, footnotes (where "code is available at" usually hides), and references. Chunks keep `section` and `page` for citations.
4. **Pass A — knowledge extraction (structured output).** Metadata, concepts with roles, concept relations, claims with evidence quotes, results rows, repository links. The model must return a quote for every claim and result; quotes are verified against the chunk text and dropped if not found.
5. **Pass B — math extraction.** On math-dense sections: each equation's LaTeX, role, symbols and meanings, dependencies on earlier equations, theorems with assumptions.
6. **Canonicalize and resolve.** Merge concepts against the alias table; resolve references to existing papers by DOI/arXiv ID, then by fuzzy title + year.
7. **Write and index.** One transaction into the warehouse, refresh the graph view, and enqueue optional enrichments: repo discovery, citation expansion, ontology engine run.

Long papers split Pass A by section group and merge results; appendices are processed only for Pass B unless the user asks for them.

## Semantic graph layer

The graph is a typed NetworkX multigraph rebuilt from the warehouse on demand (incrementally per ingested paper); agents query it through tools instead of reading raw tables.

- **Nodes:** `paper:`, `concept:<kind>:`, `claim:`, `equation:`, `theorem:`, `repo:`, `author:`. Edges carry relation type, source paper and evidence span.
- **Queries exposed as tools:** neighbourhood of a node to depth *k*; shortest path between two concepts ("how is diffusion connected to report generation in this corpus?"); papers sharing the most concepts by role (weighted Jaccard); concept co-occurrence over time; method lineage via `improves_on` / `extends`.
- **Analytics:** Louvain communities for the taxonomy draft, centrality for "core" papers and concepts, structural holes (task × dataset pairs no paper covers) for gap finding.
- **Retrieval:** hybrid of BM25 over chunks and embedding search (pgvector), re-ranked by graph proximity to the question's concepts.
- **Outputs:** an interactive single-file HTML view (Cytoscape.js) with filters by node type and year; GraphML for Gephi; JSON-LD/Turtle using the research ontology URIs for semantic-web tools.

Scale target: a 2,000-paper corpus stays in memory comfortably; beyond that, switch the view to Postgres recursive queries or a graph store behind the same tool interface.

## Research ontology engine

The engine runs after each ingest batch and keeps the ontology versioned, reviewable and reversible, so the graph improves with use instead of drifting.

1. **Core T-box (fixed).** The classes in the knowledge model; never changed by induction.
2. **Property induction.** Cluster the free-form attributes extracted per paper ("uses priors", "report-level metric", "segmentation-guided") into candidate domain properties with a definition, value type and example papers. Each candidate needs support from a minimum number of papers (e.g. 3).
3. **Reconciliation.** Alias merges by normalized name and embedding similarity, confirmed by the model with both definitions side by side; splits when one name carries two meanings; metric-variant detection from formulas and settings.
4. **Review queue.** New properties, merges and splits wait for approval in the CLI or API (`sg ontology review`); certified items are preferred in retrieval and kept on re-induction.
5. **Versioning.** Each change set is an ontology version with a diff and a rollback; reports record the version they used.
6. **Coverage check.** `corpus_check(question)` maps the question's concepts to the ontology and reports coverage; below a threshold the Librarian expands the corpus and the miss is logged as a gap.
7. **Corpus query.** `corpus_query(question)` routes each question to the cheapest path that can answer it.

| Question type | Path |
| --- | --- |
| "Which methods beat X on MIMIC-CXR RadGraph F1 since 2024?" | Generated SQL over `results` and `concepts`, with the SQL shown |
| "What does this paper's Eq. 4 assume?" | Graph + chunks for that paper |
| "Does this corpus cover calibration for medical VLMs?" | `corpus_check`; low coverage triggers expansion |
| "How is concept A connected to concept B?" | Graph shortest path |

Exports: JSON-LD/Turtle with the ontology URIs, ORKG-style comparison tables, and the warehouse itself for any SQL tool.

## Repository discovery and build-on planning

The Repo scout finds candidates from four sources, ranks them, and maps the paper's equations and components to files and functions so a researcher knows exactly where to change the code.

**Candidate sources, strongest first**

1. Links in the paper itself (abstract, footnotes, "code available at") — marked official when the repo owner matches an author or the paper says so.
2. Hugging Face paper pages, which link papers to repos, models and datasets.
3. GitHub search: arXiv ID in README, exact title in README, then method name + task.
4. Citing papers in the corpus that say they build on this work and link code.

**Ranking.** Each candidate gets a match score:

```latex
s = 0.45\,\mathbb{1}[\text{arXiv ID or DOI in README}] + 0.25\,\mathrm{sim}(\text{title},\text{README}) + 0.15\,\mathbb{1}[\text{owner} \in \text{authors}] + 0.10\,\log_{10}(1+\text{stars})/4 + 0.05\,\text{recency}
```

Weights are a starting point to tune on a labelled set (see Evaluation). Licence, last push and open-issue health are shown, not scored.

**Paper-to-code alignment.** Shallow-clone into the workspace (approval-gated, never executed by default), build a file tree and symbol index, then match equations and components to code: symbol and loss names, config keys, comments citing equation numbers, and an LLM pass that confirms each match with a code excerpt. Output: a `code_locations` table and a "repo map" — entry points, configs, data loaders, model definition, loss, and which file implements which equation.

**Build-on planner.** Given a gap (from the lit review or the ontology engine's `corpus_check`) and the repo map, the Builder proposes experiments with hypothesis, files to change, baselines, datasets, metrics, compute estimate and the main risk. Optional, opt-in: run the repo's tests or a smoke training step inside a disposable container with no network and no secrets.

## Analyzers

Each analyzer is a deterministic pipeline of structured model calls (reproducible, stored in `analyses`) that its subagent orchestrates, critiques and writes up. Later analyzers read earlier reports: the reviewer uses the math and novelty reports, and the builder uses the lit-review gaps.

### Literature review

1. **Scope:** topic, inclusion criteria and date range from `RESEARCH.md` or the request; Librarian expands the corpus by forward/backward citations and search until new papers stop adding new concepts (saturation check).
2. **Taxonomy:** method communities from the graph, named and described by the model, checked against `is_a` / `variant_of` edges.
3. **Results matrix:** method × dataset × metric from `results`, with settings flagged when not comparable (different splits, metric variants).
4. **Timeline and lineage:** who improved on whom, and when.
5. **Agreements and contradictions:** claims about the same concept pair that support or contradict each other.
6. **Gaps:** uncovered task × dataset cells, recurring stated limitations, and questions Auto Ontology marks unanswerable.
7. **Write and verify:** a sectioned review where every sentence with a fact carries `[paper_id §section p.N]`; a citation checker re-reads each cited chunk and removes or flags unsupported sentences.

### Math analysis

1. **Inventory:** equations, symbols, theorems, assumptions, and the dependency DAG.
2. **Static checks:** undefined symbols, one symbol with two meanings, equations that depend on nothing yet are labelled derived, assumptions used in a theorem but never stated.
3. **Symbolic checks (sandboxed):** parse LaTeX with SymPy (no `eval`, time-limited) to test claimed identities, simplifications, gradients and shape/dimension consistency where expressible.
4. **Derivation audit:** the model walks each derived step and labels it valid, valid with an unstated assumption, gap, or error, quoting the step.
5. **Core-math summary:** the one mathematical idea the paper rests on, what is standard (with the textbook or prior paper it comes from) and what is new.

### Core novelty

1. **Decompose** the paper into atomic contributions (problem, method component, theory result, dataset/benchmark, empirical finding).
2. **Retrieve prior art per contribution:** graph neighbours with the same role, chunk search, and external search with model-generated queries (OpenAlex, Semantic Scholar, arXiv), with the paper's own date as the cut-off.
3. **Judge each delta** against the top candidates: *novel*, *novel combination*, *incremental*, or *anticipated*, with the closest prior work, the specific difference, and confidence.
4. **Profile:** a per-contribution table plus an overall statement; it also lists prior work the paper fails to cite, which feeds the reviewer and your own related-work sections.

### Paper review

1. **Venue form** loaded as a skill (NeurIPS, ICLR, CVPR, MICCAI, ISBI, journal), so scores and sections match what reviewers see.
2. **Persona reviewers** run in parallel: methods expert, empirical rigour, theory, clarity and reproducibility. Each must anchor every weakness to a section or equation.
3. **Inputs:** claims, results, the math and novelty reports, and repo status (code released? matches the paper?).
4. **Meta-review:** merges duplicates, resolves disagreements, ranks weaknesses by severity, and lists the questions most likely to change the score.
5. **Modes:** "review this submission", "pre-submission self-review of my draft", and "rebuttal assistant" (map each reviewer point to evidence and a draft response).

## Interfaces

All four interfaces call the same tool registry and agents, so a capability added once shows up everywhere.

| Interface | Use | Shape |
| --- | --- | --- |
| CLI (`sg`) | Day-to-day research | `sg ingest <pdf/url>`, `sg ask "…"` (lead agent), `sg review`, `sg novelty`, `sg math`, `sg litreview <topic>`, `sg repos`, `sg graph export`, `sg ontology review`, `sg chat` (interactive) |
| REST API (FastAPI) | Team web UI, notebooks, pipelines | `/papers`, `/graph`, `/analyses`, `/agents/{name}/run` with SSE progress |
| MCP server | Use the tools from Claude Code, Claude Desktop or Cursor | Every registry tool exposed; write and clone tools gated by the same permission modes |
| Claude Code plugin | Run inside Claude Code with no extra runtime | Generated from the same `agents/` and `skills/` files, tool names rewritten to the MCP names |

A thin web UI (graph explorer, report viewer, review editor) can come later on top of the API; it is not on the critical path.

## Evaluation

Each component gets its own score on a fixed set before it ships, and the suite reruns on every model or prompt change; targets below are starting bars to revise after the first baseline.

| Component | Metric | Test set | Starting bar |
| --- | --- | --- | --- |
| Result extraction | Exact-match F1 on (method, dataset, metric, value) tuples | SciREX-style labels + 30 hand-labelled papers from your own field (radiology report generation, oculomics) | F1 ≥ 0.75 |
| Concept extraction | Precision / recall after canonicalization | Same 30 papers | P ≥ 0.85 |
| Equation extraction | LaTeX match (normalized) and symbol-meaning accuracy | 30 papers with arXiv LaTeX source as ground truth | ≥ 0.90 equations recovered |
| Repo linking | Top-1 accuracy, official-repo recall | Paper–repo pairs from the Papers with Code archive + your labelled set | top-1 ≥ 0.85 |
| Math audit | Detection recall on injected errors (sign flips, dropped terms, swapped indices) | Correct derivations with seeded errors | recall ≥ 0.7, false alarms ≤ 1 per paper |
| Novelty | Agreement with reviewer novelty judgements; recall of prior work reviewers cited | Public ICLR reviews on OpenReview | missing-prior-work recall ≥ 0.5 |
| Review | Weakness recall vs. human reviews; score correlation | Same OpenReview set | Spearman ≥ 0.4 |
| Lit review | Citation support rate; reference overlap with a published survey | 3 recent surveys in your area | support ≥ 0.95 |
| Ontology answers | Correct answer + valid SQL on corpus questions | 50 hand-written corpus questions | ≥ 0.8 |
| Schema induction and reconciliation | Expert acceptance rate of induced properties; merge precision; alignment with ORKG properties where they exist | 200-paper corpora in radiology report generation and oculomics, reviewed by you and two collaborators | acceptance ≥ 0.7, merge precision ≥ 0.9 |

The novelty and review sets use papers published before the model's training cut-off only as a sanity check; the real test uses papers newer than the cut-off, so the model cannot recall the reviews.

## Roadmap

The ontology engine (phase 2) comes before the analyzers because every analyzer reads its certified concepts; the gates reuse the evaluation targets above.

&#91;embedded content: roadmap · 6 phases, 6 gates\]

A usable slice for your own reading ships at the end of phase 1: ingest, graph view and cited Q&A over your papers.

## Risks and open decisions

| Risk | Mitigation |
| --- | --- |
| Hallucinated claims or results enter the graph | Mandatory evidence quote, verified against chunk text; unverified rows stored with `confidence=low` and excluded from reports by default |
| PDF math is garbled | Prefer arXiv LaTeX source; GROBID/OCR fallback; math audit refuses to judge equations it could not parse cleanly |
| Novelty verdicts overstate ("novel" because retrieval missed prior work) | Verdict requires a minimum number of retrieved candidates; low-recall searches downgrade confidence and say so |
| Re-induction undoes curated ontology changes | Certified items are locked; every change set is a versioned diff with rollback |
| Induced properties are noisy or redundant | Minimum paper support per property, a merge pass, and a review queue before anything is certified |
| Untrusted code from cloned repos | Clone only, never execute by default; optional runs in a no-network container |
| API rate limits (Semantic Scholar, GitHub) | API keys, caching every response in the workspace, back-off |
| Cost on large corpora | Haiku for extraction helpers, prompt caching of paper text, batch API for bulk ingest |
| Licensing of paper PDFs and repos | Store only what the user uploads or open-access sources; show repo licence before any build-on plan |

**Open decisions**

- [ ] Own agent loop vs. building on the Claude Agent SDK (SDK gives hooks, subagents and sessions for free; own loop gives provider independence for NIM)
- [ ] Whether to offer Auto Ontology later as an optional SQL add-on over the warehouse
- [ ] Embedding model: general-purpose vs. a scientific-text embedder
- [ ] GROBID as a required service or optional
- [ ] First domain to tune on: radiology report generation, oculomics, or general ML
- [ ] Whether sandboxed code execution is in scope for v1
