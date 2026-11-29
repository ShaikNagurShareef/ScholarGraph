"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { Core, ElementDefinition, NodeSingular } from "cytoscape";
import { ArrowUpRight, Download, Maximize2, Minus, Network, Plus, Route, Search, X } from "lucide-react";
import { api, errMsg, GraphNodeData, GraphResponse } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Tex } from "@/components/Markdown";
import { Alert, Badge, Button, ButtonLink, cx, EmptyState, IconButton, Input, Menu, Spinner, toast } from "@/components/ui";

const TYPES = [
  { key: "paper", label: "Papers", color: "#2447D6" },
  { key: "concept", label: "Concepts", color: "#0E9384" },
  { key: "claim", label: "Claims", color: "#F79009" },
  { key: "equation", label: "Equations", color: "#DD2590" },
  { key: "repo", label: "Repositories", color: "#344054" },
];
const KIND_COLOR: Record<string, string> = {
  task: "#155EEF",
  method: "#7A5AF8",
  model: "#DD2590",
  dataset: "#0E9384",
  metric: "#E04F16",
  theory: "#667085",
  tool: "#15B79E",
};
const COLOR: Record<string, string> = Object.fromEntries(TYPES.map((t) => [t.key, t.color]));
const nodeColor = (d: { type?: string; kind?: string }) =>
  d.type === "concept" && d.kind ? KIND_COLOR[d.kind] ?? COLOR.concept : COLOR[d.type ?? ""] ?? "#98A2B3";

export default function GraphPage() {
  return (
    <Suspense>
      <GraphView />
    </Suspense>
  );
}

function GraphView() {
  const { wsId } = useWorkspace();
  const params = useSearchParams();
  const focusLabel = params.get("focus");
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  const [types, setTypes] = useState<string[]>(["paper", "concept", "equation", "repo"]);
  const [data, setData] = useState<GraphResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<GraphNodeData | null>(null);
  const [picked, setPicked] = useState<GraphNodeData[]>([]);
  const [search, setSearch] = useState("");
  const [path, setPath] = useState<string[] | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.graph(wsId, types));
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [wsId, types]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const el = containerRef.current;
    if (!data || !el || data.elements.nodes.length === 0) return;
    let cancelled = false;
    let cy: Core | null = null;
    let ro: ResizeObserver | null = null;
    (async () => {
      const cytoscape = (await import("cytoscape")).default;
      if (cancelled) return;
      const ids = new Set(data.elements.nodes.map((n) => n.data.id));
      const degree = new Map<string, number>();
      data.elements.edges.forEach((e) => {
        degree.set(e.data.source, (degree.get(e.data.source) ?? 0) + 1);
        degree.set(e.data.target, (degree.get(e.data.target) ?? 0) + 1);
      });
      const elements: ElementDefinition[] = [
        ...data.elements.nodes.map((n) => ({
          group: "nodes" as const,
          data: { ...n.data, _deg: degree.get(n.data.id) ?? 0, _color: nodeColor(n.data) },
        })),
        ...data.elements.edges
          .filter((e) => ids.has(e.data.source) && ids.has(e.data.target))
          .map((e) => ({ group: "edges" as const, data: e.data })),
      ];
      cy = cytoscape({
        container: el,
        elements,
        minZoom: 0.15,
        maxZoom: 3,
        style: [
          {
            selector: "node",
            style: {
              "background-color": "data(_color)",
              label: (n: NodeSingular) => {
                const raw = String(n.data("label") ?? "");
                const l = raw.startsWith("\\") ? "Equation" : raw;
                return l.length > 34 ? l.slice(0, 32) + "…" : l;
              },
              color: "#344054",
              "font-size": 9,
              "font-weight": 500,
              "text-valign": "bottom",
              "text-margin-y": 5,
              "text-background-color": "#ffffff",
              "text-background-opacity": 0.85,
              "text-background-padding": "2px",
              "text-background-shape": "roundrectangle",
              "min-zoomed-font-size": 7,
              width: (n: NodeSingular) => (n.data("type") === "paper" ? 34 : 12 + Math.min(16, (n.data("_deg") as number) * 2)),
              height: (n: NodeSingular) => (n.data("type") === "paper" ? 34 : 12 + Math.min(16, (n.data("_deg") as number) * 2)),
              shape: (n: NodeSingular) =>
                n.data("type") === "equation" ? "round-rectangle" : n.data("type") === "repo" ? "round-diamond" : "ellipse",
              "border-width": (n: NodeSingular) => (n.data("type") === "paper" ? 4 : 2),
              "border-color": "#ffffff",
            },
          },
          {
            selector: "node[type = 'paper']",
            style: { "font-size": 11, "font-weight": 600, color: "#101828", "text-max-width": "180px", "text-wrap": "ellipsis" },
          },
          {
            selector: "edge",
            style: {
              width: 1.2,
              "line-color": "#D0D5DD",
              "target-arrow-color": "#D0D5DD",
              "target-arrow-shape": "triangle",
              "arrow-scale": 0.7,
              "curve-style": "bezier",
            },
          },
          { selector: "node:selected", style: { "border-color": "#2447D6", "border-width": 4, "underlay-color": "#2447D6", "underlay-opacity": 0.12, "underlay-padding": 8 } },
          { selector: ".picked", style: { "border-color": "#F79009", "border-width": 4 } },
          { selector: ".faded", style: { opacity: 0.12 } },
          { selector: "node.hl", style: { "border-color": "#F79009", "border-width": 4, opacity: 1 } },
          { selector: "edge.hl", style: { width: 3, "line-color": "#F79009", "target-arrow-color": "#F79009", opacity: 1 } },
        ],
        layout: { name: "preset" },
      });
      cyRef.current = cy;
      (window as unknown as { __sgcy?: Core }).__sgcy = cy;
      const runLayout = () => {
        if (!cy) return;
        cy.resize();
        cy.layout({
          name: "cose",
          animate: false,
          randomize: true,
          nodeRepulsion: () => 16000,
          idealEdgeLength: () => 110,
          gravity: 0.35,
          numIter: 1500,
          padding: 48,
          fit: true,
        }).run();
        if (cy.zoom() > 1.3) {
          cy.zoom(1.3);
          cy.center();
        }
        if (focusLabel) {
          const fl = focusLabel.toLowerCase();
          const nodes = cy.nodes();
          let m = nodes.filter((n) => String(n.data("label") ?? "").toLowerCase() === fl);
          if (m.empty()) m = nodes.filter((n) => String(n.data("label") ?? "").toLowerCase().includes(fl));
          const node = m.first();
          if (node.nonempty()) {
            node.select();
            cy.animate({ center: { eles: node }, zoom: 1.4 }, { duration: 400 });
            setSelected(node.data() as GraphNodeData);
          }
        }
      };
      requestAnimationFrame(runLayout);
      ro = new ResizeObserver(() => cy?.resize());
      ro.observe(el);
      cy.on("tap", "node", (evt) => {
        const d = evt.target.data() as GraphNodeData;
        setSelected(d);
        setPicked((prev) => {
          const next = [...prev.filter((p) => p.id !== d.id), d].slice(-2);
          cy?.nodes().removeClass("picked");
          next.forEach((p) => cy?.getElementById(p.id).addClass("picked"));
          return next;
        });
      });
      cy.on("tap", (evt) => {
        if (evt.target === cy) setSelected(null);
      });
    })();
    return () => {
      cancelled = true;
      ro?.disconnect();
      cy?.destroy();
      cyRef.current = null;
      setPicked([]);
      setSelected(null);
      setPath(null);
    };
  }, [data, focusLabel]);

  function focus(e: FormEvent) {
    e.preventDefault();
    const cy = cyRef.current;
    const q = search.trim().toLowerCase();
    if (!cy || !q) return;
    const match = cy.nodes().filter((n) => String(n.data("label") ?? "").toLowerCase().includes(q)).first();
    if (match.empty()) {
      toast.err(`No node matches “${search}”`);
      return;
    }
    cy.elements().unselect();
    match.select();
    cy.animate({ center: { eles: match }, zoom: 1.4 }, { duration: 350 });
    setSelected(match.data() as GraphNodeData);
  }

  function clearPath() {
    cyRef.current?.elements().removeClass("hl faded picked");
    setPicked([]);
    setPath(null);
  }

  async function shortestPath() {
    const cy = cyRef.current;
    if (!cy || picked.length < 2) return;
    try {
      const { path: p } = await api.graphPath(wsId, picked[0].id, picked[1].id);
      cy.elements().removeClass("hl faded");
      if (!p?.length) {
        setPath([]);
        return;
      }
      cy.elements().addClass("faded");
      p.forEach((id, i) => {
        cy.getElementById(id).removeClass("faded").addClass("hl");
        if (i > 0)
          cy.edges()
            .filter((e) => (e.source().id() === p[i - 1] && e.target().id() === id) || (e.source().id() === id && e.target().id() === p[i - 1]))
            .removeClass("faded")
            .addClass("hl");
      });
      cy.animate({ fit: { eles: cy.nodes().filter((n) => p.includes(n.id())), padding: 120 } }, { duration: 400 });
      setPath(p.map((id) => String(cy.getElementById(id).data("label") ?? id)));
    } catch (e) {
      toast.err(errMsg(e));
    }
  }

  const zoom = (f: number) => {
    const cy = cyRef.current;
    if (cy) cy.zoom({ level: cy.zoom() * f, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
  };

  const paperId = selected?.type === "paper" ? String(selected.ref ?? selected.id).replace(/^paper:/, "") : null;
  const empty = data && data.elements.nodes.length === 0;

  return (
    <div className="flex h-screen flex-col">
      <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-ink-200 bg-white px-6">
        <div className="flex min-w-0 items-center gap-4">
          <h1 className="text-lg font-semibold tracking-tight text-ink-900">Knowledge graph</h1>
          {data && (
            <div className="hidden items-center gap-3 text-[13px] text-ink-500 md:flex">
              <span><b className="font-semibold tabular-nums text-ink-900">{data.stats.nodes}</b> nodes</span>
              <span className="text-ink-300">•</span>
              <span><b className="font-semibold tabular-nums text-ink-900">{data.stats.edges}</b> edges</span>
              <span className="text-ink-300">•</span>
              <span><b className="font-semibold tabular-nums text-ink-900">{data.stats.communities}</b> communities</span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <form onSubmit={focus}>
            <Input icon={Search} placeholder="Find a node" className="w-56" value={search} onChange={(e) => setSearch(e.target.value)} />
          </form>
          <Menu
            trigger={() => (
              <Button variant="secondary" icon={Download}>
                Export
              </Button>
            )}
            items={[
              { label: "GraphML (Gephi)", onClick: () => api.exportGraph(wsId, "graphml").catch((e) => toast.err(errMsg(e))) },
              { label: "JSON-LD (RDF)", onClick: () => api.exportGraph(wsId, "jsonld").catch((e) => toast.err(errMsg(e))) },
            ]}
          />
        </div>
      </header>

      <div className="dot-grid relative min-h-0 flex-1 overflow-hidden">
        <div className="absolute inset-0">
          <div ref={containerRef} style={{ width: "100%", height: "100%" }} />
        </div>

        {loading && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Spinner className="h-6 w-6" />
          </div>
        )}
        {empty && !loading && (
          <div className="absolute inset-0 flex items-center justify-center">
            <EmptyState icon={Network} title="The graph builds as papers are processed" action={<ButtonLink href="/app" variant="secondary">Open library</ButtonLink>} />
          </div>
        )}
        {error && (
          <div className="absolute left-1/2 top-6 w-[28rem] max-w-[90%] -translate-x-1/2">
            <Alert>{error}</Alert>
          </div>
        )}

        {/* Legend / filters */}
        <div className="absolute left-5 top-5 w-52 rounded-xl border border-ink-200 bg-white/95 p-2 shadow-card backdrop-blur">
          {TYPES.map((t) => {
            const on = types.includes(t.key);
            return (
              <button
                key={t.key}
                onClick={() => setTypes((prev) => (on ? prev.filter((x) => x !== t.key) : [...prev, t.key]))}
                className={cx(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors hover:bg-ink-50",
                  on ? "text-ink-800" : "text-ink-400",
                )}
              >
                <span
                  className={cx("flex h-4 w-4 items-center justify-center rounded border", on ? "border-transparent" : "border-ink-300 bg-white")}
                  style={on ? { background: t.color } : undefined}
                >
                  {on && <svg viewBox="0 0 12 12" className="h-2.5 w-2.5"><path d="M2.5 6.5l2.2 2L9.5 3.5" stroke="#fff" strokeWidth="1.8" fill="none" /></svg>}
                </span>
                {t.label}
              </button>
            );
          })}
          {types.includes("concept") && (
            <div className="mt-1 border-t border-ink-100 px-2.5 pb-1 pt-2.5">
              <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
                {Object.entries(KIND_COLOR).map(([k, c]) => (
                  <span key={k} className="flex items-center gap-1.5 text-[11px] capitalize text-ink-500">
                    <span className="h-2 w-2 rounded-full" style={{ background: c }} />
                    {k}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Zoom controls */}
        <div className="absolute bottom-5 left-5 flex flex-col rounded-xl border border-ink-200 bg-white shadow-card">
          <IconButton icon={Plus} label="Zoom in" onClick={() => zoom(1.25)} />
          <IconButton icon={Minus} label="Zoom out" onClick={() => zoom(0.8)} />
          <IconButton icon={Maximize2} label="Fit" onClick={() => cyRef.current?.fit(undefined, 48)} />
        </div>

        {/* Path bar */}
        {(picked.length > 0 || path) && (
          <div className="absolute bottom-5 left-1/2 flex max-w-[min(720px,90%)] -translate-x-1/2 items-center gap-3 rounded-xl border border-ink-200 bg-white px-3 py-2 shadow-pop">
            {path ? (
              path.length ? (
                <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto text-[13px]">
                  {path.map((p, i) => (
                    <span key={i} className="flex shrink-0 items-center gap-1.5">
                      {i > 0 && <span className="text-ink-300">→</span>}
                      <span className="rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-800">{p.length > 28 ? p.slice(0, 27) + "…" : p}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <span className="text-[13px] text-ink-600">No connecting path</span>
              )
            ) : (
              <span className="text-[13px] text-ink-600">
                {picked.length === 1 ? "Select a second node" : `${short(picked[0].label)} ↔ ${short(picked[1].label)}`}
              </span>
            )}
            {picked.length === 2 && !path && (
              <Button size="sm" icon={Route} onClick={shortestPath}>
                Shortest path
              </Button>
            )}
            <IconButton icon={X} label="Clear" onClick={clearPath} />
          </div>
        )}

        {/* Inspector */}
        {selected && (
          <aside className="animate-in absolute bottom-5 right-5 top-5 flex w-[22rem] flex-col overflow-hidden rounded-xl border border-ink-200 bg-white shadow-pop">
            <div className="flex items-center justify-between border-b border-ink-100 px-5 py-3">
              <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink-500">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: nodeColor(selected) }} />
                {selected.type}
                {selected.kind ? ` · ${selected.kind}` : ""}
              </span>
              <IconButton icon={X} label="Close" onClick={() => setSelected(null)} />
            </div>
            <div className="scroll-thin flex-1 overflow-y-auto p-5">
              <h2 className="text-base font-semibold leading-6 text-ink-900">{selected.label}</h2>
              {selected.type === "equation" && typeof selected.latex === "string" && (
                <div className="mt-4 overflow-x-auto rounded-lg bg-ink-50 p-3">
                  <Tex latex={selected.latex} display />
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {selected.year != null && <Badge>{String(selected.year)}</Badge>}
                {typeof selected.role === "string" && <Badge>{selected.role}</Badge>}
                {selected.certified === true && <Badge tone="green">Certified</Badge>}
                {selected.community != null && <Badge tone="blue">Community {String(selected.community)}</Badge>}
              </div>
              <Neighbours cy={cyRef.current} id={selected.id} onPick={(d) => setSelected(d)} />
            </div>
            {(paperId || (selected.type === "repo" && typeof selected.url === "string")) && (
              <div className="border-t border-ink-100 p-4">
                {paperId ? (
                  <ButtonLink href={`/app/papers/${paperId}`} className="w-full" icon={ArrowUpRight}>
                    Open paper
                  </ButtonLink>
                ) : (
                  <a href={String(selected.url)} target="_blank" rel="noreferrer" className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-ink-900 text-sm font-medium text-white hover:bg-ink-800">
                    Open repository <ArrowUpRight className="h-4 w-4" />
                  </a>
                )}
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function Neighbours({ cy, id, onPick }: { cy: Core | null; id: string; onPick: (d: GraphNodeData) => void }) {
  if (!cy) return null;
  const node = cy.getElementById(id);
  if (node.empty()) return null;
  const items = node.connectedEdges().map((e) => {
    const other = e.source().id() === id ? e.target() : e.source();
    return { rel: String(e.data("relation") ?? ""), d: other.data() as GraphNodeData };
  });
  if (!items.length) return null;
  return (
    <div className="mt-6">
      <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-500">Connections · {items.length}</div>
      <ul className="divide-y divide-ink-100 rounded-lg border border-ink-200">
        {items.slice(0, 40).map((it, i) => (
          <li key={i}>
            <button
              onClick={() => {
                cy.elements().unselect();
                cy.getElementById(it.d.id).select();
                cy.animate({ center: { eles: cy.getElementById(it.d.id) } }, { duration: 300 });
                onPick(it.d);
              }}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13px] hover:bg-ink-50"
            >
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: nodeColor(it.d) }} />
              <span className="min-w-0 flex-1 truncate text-ink-800">{it.d.label}</span>
              <span className="shrink-0 text-[11px] text-ink-400">{it.rel.replace(/_/g, " ")}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function short(s: string) {
  return s.length > 24 ? s.slice(0, 23) + "…" : s;
}
