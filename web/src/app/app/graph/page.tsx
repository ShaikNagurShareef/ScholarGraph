"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { Core, ElementDefinition, NodeSingular } from "cytoscape";
import { api, errMsg, GraphNodeData, GraphResponse } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Button, cx, ErrorBox, inputCls, Spinner } from "@/components/ui";
import { Download, ExternalLink, Route, Search, X } from "lucide-react";

const TYPES = [
  { key: "paper", label: "Papers", color: "#818cf8" },
  { key: "concept", label: "Concepts", color: "#34d399" },
  { key: "claim", label: "Claims", color: "#fbbf24" },
  { key: "equation", label: "Equations", color: "#f472b6" },
  { key: "repo", label: "Repos", color: "#38bdf8" },
];
const COLOR: Record<string, string> = Object.fromEntries(TYPES.map((t) => [t.key, t.color]));

export default function GraphPage() {
  const { wsId } = useWorkspace();
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  const [types, setTypes] = useState<string[]>(["paper", "concept", "claim", "equation", "repo"]);
  const [data, setData] = useState<GraphResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<GraphNodeData | null>(null);
  const [picked, setPicked] = useState<GraphNodeData[]>([]);
  const [search, setSearch] = useState("");
  const [pathInfo, setPathInfo] = useState<string | null>(null);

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

  // build cytoscape
  useEffect(() => {
    if (!data || !containerRef.current) return;
    let cancelled = false;
    let cy: Core | null = null;
    (async () => {
      const cytoscape = (await import("cytoscape")).default;
      if (cancelled || !containerRef.current) return;
      const nodeIds = new Set(data.elements.nodes.map((n) => n.data.id));
      const elements: ElementDefinition[] = [
        ...data.elements.nodes.map((n) => ({ group: "nodes" as const, data: n.data })),
        ...data.elements.edges
          .filter((e) => nodeIds.has(e.data.source) && nodeIds.has(e.data.target))
          .map((e) => ({ group: "edges" as const, data: e.data })),
      ];
      cy = cytoscape({
        container: containerRef.current,
        elements,
        wheelSensitivity: 0.3,
        style: [
          {
            selector: "node",
            style: {
              "background-color": (ele: NodeSingular) => COLOR[ele.data("type")] ?? "#71717a",
              label: (ele: NodeSingular) => {
                const l = String(ele.data("label") ?? "");
                return l.length > 40 ? l.slice(0, 38) + "..." : l;
              },
              color: "#d4d4d8",
              "font-size": 9,
              "text-valign": "bottom",
              "text-margin-y": 4,
              "text-outline-color": "#09090b",
              "text-outline-width": 2,
              width: (ele: NodeSingular) => (ele.data("type") === "paper" ? 26 : 14),
              height: (ele: NodeSingular) => (ele.data("type") === "paper" ? 26 : 14),
              "border-width": 0,
            },
          },
          {
            selector: "edge",
            style: {
              width: 1,
              "line-color": "#3f3f46",
              "target-arrow-color": "#3f3f46",
              "target-arrow-shape": "triangle",
              "arrow-scale": 0.6,
              "curve-style": "bezier",
              opacity: 0.8,
            },
          },
          { selector: "node:selected", style: { "border-width": 3, "border-color": "#fafafa" } },
          { selector: ".picked", style: { "border-width": 3, "border-color": "#facc15" } },
          { selector: ".faded", style: { opacity: 0.12 } },
          {
            selector: "node.path",
            style: { "border-width": 3, "border-color": "#facc15", opacity: 1 },
          },
          {
            selector: "edge.path",
            style: { width: 3, "line-color": "#facc15", "target-arrow-color": "#facc15", opacity: 1 },
          },
        ],
        layout: { name: "cose", animate: false, nodeRepulsion: () => 8000, idealEdgeLength: () => 60, padding: 30 },
      });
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
      cyRef.current = cy;
    })();
    return () => {
      cancelled = true;
      cy?.destroy();
      cyRef.current = null;
      setPicked([]);
      setSelected(null);
      setPathInfo(null);
    };
  }, [data]);

  function focus(e: FormEvent) {
    e.preventDefault();
    const cy = cyRef.current;
    const q = search.trim().toLowerCase();
    if (!cy || !q) return;
    const match = cy
      .nodes()
      .filter((n) => String(n.data("label") ?? "").toLowerCase().includes(q) || n.id().toLowerCase() === q)
      .first();
    if (match.empty()) {
      setError(`No node matching "${search}"`);
      return;
    }
    setError(null);
    cy.elements().unselect();
    match.select();
    cy.animate({ center: { eles: match }, zoom: 1.6 }, { duration: 400 });
    setSelected(match.data() as GraphNodeData);
  }

  function clearPath() {
    const cy = cyRef.current;
    cy?.elements().removeClass("path faded picked");
    setPicked([]);
    setPathInfo(null);
  }

  async function shortestPath() {
    const cy = cyRef.current;
    if (!cy || picked.length < 2) return;
    setPathInfo("…");
    try {
      const { path } = await api.graphPath(wsId, picked[0].id, picked[1].id);
      cy.elements().removeClass("path");
      if (!path?.length) {
        setPathInfo("No path");
        return;
      }
      cy.elements().addClass("faded");
      const ids = new Set(path);
      path.forEach((id, i) => {
        cy.getElementById(id).removeClass("faded").addClass("path");
        if (i > 0) {
          const prev = path[i - 1];
          cy.edges()
            .filter(
              (e) =>
                (e.source().id() === prev && e.target().id() === id) ||
                (e.source().id() === id && e.target().id() === prev),
            )
            .removeClass("faded")
            .addClass("path");
        }
      });
      const eles = cy.nodes().filter((n) => ids.has(n.id()));
      cy.animate({ fit: { eles, padding: 80 } }, { duration: 400 });
      setPathInfo(path.map((id) => cy.getElementById(id).data("label") || id).join(" → "));
    } catch (e) {
      setPathInfo(errMsg(e));
    }
  }

  async function exportAs(format: "graphml" | "jsonld") {
    try {
      await api.exportGraph(wsId, format);
    } catch (e) {
      setError(errMsg(e));
    }
  }

  const paperId =
    selected?.type === "paper"
      ? String(selected.ref ?? selected.paper_id ?? selected.id).replace(/^paper[:_]/, "")
      : null;
  const panel = "rounded-lg border border-zinc-800 bg-zinc-950/90 backdrop-blur";

  return (
    <div className="relative h-screen w-full overflow-hidden bg-zinc-950">
      <div ref={containerRef} className="absolute inset-0" />

      {data && data.elements.nodes.length === 0 && !loading && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-zinc-500">
          Empty graph
        </div>
      )}
      {loading && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Spinner className="h-6 w-6" />
        </div>
      )}

      <div className={cx(panel, "absolute left-4 top-4 flex flex-wrap items-center gap-2 p-2")}>
        <form onSubmit={focus} className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            className={cx(inputCls, "w-52 pl-8")}
            placeholder="Search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </form>
        <div className="mx-1 h-5 w-px bg-zinc-800" />
        {TYPES.map((t) => {
          const on = types.includes(t.key);
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTypes((prev) => (on ? prev.filter((x) => x !== t.key) : [...prev, t.key]))}
              className={cx(
                "flex h-9 items-center gap-2 rounded-lg px-3 text-sm transition-colors",
                on ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300",
              )}
            >
              <span className="h-2 w-2 rounded-full" style={{ background: on ? t.color : "#52525b" }} />
              {t.label}
            </button>
          );
        })}
        <div className="mx-1 h-5 w-px bg-zinc-800" />
        <Button variant="ghost" title="Export GraphML" onClick={() => exportAs("graphml")}>
          <Download className="h-4 w-4" /> GraphML
        </Button>
        <Button variant="ghost" title="Export JSON-LD" onClick={() => exportAs("jsonld")}>
          <Download className="h-4 w-4" /> JSON-LD
        </Button>
      </div>

      <div className="absolute bottom-4 left-4 flex max-w-[calc(100%-2rem)] flex-wrap items-center gap-2">
        {data && (
          <div className={cx(panel, "flex h-9 items-center gap-4 px-3 text-sm tabular-nums text-zinc-400")}>
            <span>
              <span className="text-zinc-100">{data.stats.nodes}</span> nodes
            </span>
            <span>
              <span className="text-zinc-100">{data.stats.edges}</span> edges
            </span>
            <span>
              <span className="text-zinc-100">{data.stats.communities}</span> communities
            </span>
          </div>
        )}
        {picked.length === 2 && (
          <Button onClick={shortestPath} title="Shortest path between selected nodes">
            <Route className="h-4 w-4" /> Shortest path
          </Button>
        )}
        {(picked.length > 0 || pathInfo) && (
          <Button variant="secondary" onClick={clearPath} title="Clear selection">
            <X className="h-4 w-4" />
          </Button>
        )}
        {pathInfo && (
          <div className={cx(panel, "flex h-9 max-w-xl items-center truncate px-3 text-sm text-amber-300")}>{pathInfo}</div>
        )}
      </div>

      {error && (
        <div className="absolute left-1/2 top-20 w-96 max-w-[90%] -translate-x-1/2">
          <ErrorBox message={error} />
        </div>
      )}

      {selected && (
        <aside className={cx(panel, "absolute bottom-4 right-4 top-4 w-80 overflow-y-auto p-4")}>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm capitalize text-zinc-400">
              <span className="h-2 w-2 rounded-full" style={{ background: COLOR[selected.type] ?? "#52525b" }} />
              {selected.type}
              {selected.kind ? ` · ${selected.kind}` : ""}
            </span>
            <button onClick={() => setSelected(null)} className="text-zinc-500 hover:text-white" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
          <h2 className="mt-4 text-base font-semibold text-white">{selected.label}</h2>
          {paperId && (
            <Link
              href={`/app/papers/${paperId}`}
              className="mt-4 inline-flex items-center gap-2 text-sm text-indigo-400 hover:text-indigo-300"
            >
              Open paper <ExternalLink className="h-4 w-4" />
            </Link>
          )}
          <dl className="mt-6 space-y-3 text-sm">
            {Object.entries(selected)
              .filter(([k]) => k !== "label" && k !== "type" && k !== "kind")
              .map(([k, v]) => (
                <div key={k}>
                  <dt className="text-zinc-500">{k}</dt>
                  <dd className="break-words font-mono text-zinc-300">
                    {typeof v === "object" ? JSON.stringify(v) : String(v)}
                  </dd>
                </div>
              ))}
          </dl>
        </aside>
      )}
    </div>
  );
}
