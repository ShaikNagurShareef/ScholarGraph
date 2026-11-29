"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { Core, ElementDefinition, NodeSingular } from "cytoscape";
import { api, errMsg, GraphNodeData, GraphResponse } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Button, cx, ErrorBox, inputCls, Spinner } from "@/components/ui";

const TYPES = [
  { key: "paper", label: "Papers", color: "#6366f1" },
  { key: "concept", label: "Concepts", color: "#10b981" },
  { key: "claim", label: "Claims", color: "#f59e0b" },
  { key: "equation", label: "Equations", color: "#ec4899" },
  { key: "repo", label: "Repos", color: "#0ea5e9" },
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
              "background-color": (ele: NodeSingular) => COLOR[ele.data("type")] ?? "#94a3b8",
              label: (ele: NodeSingular) => {
                const l = String(ele.data("label") ?? "");
                return l.length > 40 ? l.slice(0, 38) + "..." : l;
              },
              color: "#cbd5e1",
              "font-size": 9,
              "text-valign": "bottom",
              "text-margin-y": 4,
              "text-outline-color": "#020617",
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
              "line-color": "#334155",
              "target-arrow-color": "#334155",
              "target-arrow-shape": "triangle",
              "arrow-scale": 0.6,
              "curve-style": "bezier",
              opacity: 0.8,
            },
          },
          { selector: "node:selected", style: { "border-width": 3, "border-color": "#f8fafc" } },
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
    setPathInfo("Finding path...");
    try {
      const { path } = await api.graphPath(wsId, picked[0].id, picked[1].id);
      cy.elements().removeClass("path");
      if (!path?.length) {
        setPathInfo("No path between these nodes.");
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
      setPathInfo(`Path length ${path.length - 1}: ${path.map((id) => cy.getElementById(id).data("label") || id).join(" → ")}`);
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

  const paperId = selected?.type === "paper" ? String(selected.paper_id ?? selected.id).replace(/^paper[:_]/, "") : null;

  return (
    <div className="flex h-screen flex-col md:h-screen">
      <div className="flex flex-wrap items-center gap-3 border-b border-zinc-800 px-4 py-3">
        <h1 className="mr-2 text-lg font-semibold text-white">Graph</h1>
        <div className="flex flex-wrap items-center gap-3">
          {TYPES.map((t) => (
            <label key={t.key} className="flex items-center gap-1.5 text-xs text-zinc-300">
              <input
                type="checkbox"
                className="accent-indigo-500"
                checked={types.includes(t.key)}
                onChange={(e) =>
                  setTypes((prev) => (e.target.checked ? [...prev, t.key] : prev.filter((x) => x !== t.key)))
                }
              />
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: t.color }} />
              {t.label}
            </label>
          ))}
        </div>
        <form onSubmit={focus} className="ml-auto flex gap-2">
          <input
            className={cx(inputCls, "w-48 py-1.5")}
            placeholder="Search node..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button type="submit" variant="secondary">
            Focus
          </Button>
        </form>
        <Button variant="secondary" onClick={() => exportAs("graphml")}>
          GraphML
        </Button>
        <Button variant="secondary" onClick={() => exportAs("jsonld")}>
          JSON-LD
        </Button>
      </div>

      <div className="flex items-center gap-4 border-b border-zinc-800 px-4 py-2 text-xs text-zinc-400">
        {loading ? (
          <span className="flex items-center gap-2">
            <Spinner /> Loading graph...
          </span>
        ) : data ? (
          <span>
            {data.stats.nodes} nodes · {data.stats.edges} edges · {data.stats.communities} communities
          </span>
        ) : null}
        <span className="text-zinc-500">Click two nodes to find the shortest path.</span>
        {picked.length === 2 && (
          <Button className="py-1 text-xs" onClick={shortestPath}>
            Shortest path
          </Button>
        )}
        {(picked.length > 0 || pathInfo) && (
          <Button variant="ghost" className="py-1 text-xs" onClick={clearPath}>
            Clear
          </Button>
        )}
        {pathInfo && <span className="truncate text-amber-300">{pathInfo}</span>}
      </div>

      {error && (
        <div className="px-4 pt-2">
          <ErrorBox message={error} />
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        <div ref={containerRef} className="h-full min-h-[400px] flex-1 bg-zinc-950" />
        {data && data.elements.nodes.length === 0 && !loading && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-zinc-500">
            The graph is empty. Add papers in the Library.
          </div>
        )}
        {selected && (
          <aside className="absolute right-0 top-0 h-full w-80 overflow-y-auto border-l border-zinc-800 bg-zinc-900/95 p-4 backdrop-blur">
            <div className="flex items-start justify-between gap-2">
              <span
                className="rounded-full px-2 py-0.5 text-xs font-medium capitalize text-white"
                style={{ background: COLOR[selected.type] ?? "#475569" }}
              >
                {selected.type}
                {selected.kind ? ` · ${selected.kind}` : ""}
              </span>
              <button onClick={() => setSelected(null)} className="text-zinc-500 hover:text-white" aria-label="Close">
                &times;
              </button>
            </div>
            <h2 className="mt-3 text-sm font-semibold text-white">{selected.label}</h2>
            {paperId && (
              <Link
                href={`/app/papers/${paperId}`}
                className="mt-3 inline-block text-sm text-indigo-400 hover:text-indigo-300"
              >
                Open paper &rarr;
              </Link>
            )}
            <dl className="mt-4 space-y-2 text-xs">
              {Object.entries(selected)
                .filter(([k]) => k !== "label")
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
    </div>
  );
}
