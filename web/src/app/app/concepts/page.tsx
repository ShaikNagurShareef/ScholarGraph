"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Lightbulb, Network, Search } from "lucide-react";
import { api, CorpusConcept, errMsg } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Alert, Card, cx, EmptyState, Input, PageHeader, Skeleton, table, Tabs, Tooltip } from "@/components/ui";

const KIND_COLOR: Record<string, string> = { task: "#155EEF", method: "#7A5AF8", model: "#DD2590", dataset: "#0E9384", metric: "#E04F16", theory: "#667085", tool: "#15B79E" };

export default function ConceptsPage() {
  const { wsId } = useWorkspace();
  const [rows, setRows] = useState<CorpusConcept[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState("all");
  const [q, setQ] = useState("");
  useEffect(() => {
    api.corpusConcepts(wsId).then(setRows).catch((e) => setError(errMsg(e)));
  }, [wsId]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows?.length ?? 0 };
    rows?.forEach((r) => (c[r.kind] = (c[r.kind] ?? 0) + 1));
    return c;
  }, [rows]);
  const list = (rows ?? [])
    .filter((r) => (kind === "all" || r.kind === kind) && (!q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => b.papers.length - a.papers.length || a.name.localeCompare(b.name));
  return (
    <>
      <PageHeader title="Concepts" crumbs={[{ label: "Corpus" }]} />
      {error && <Alert>{error}</Alert>}
      <Card pad={false} className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-4 px-5 pt-4">
          <Tabs
            className="border-none"
            value={kind}
            onChange={setKind}
            tabs={[{ key: "all", label: "All", count: counts.all }, ...Object.keys(KIND_COLOR).filter((k) => counts[k]).map((k) => ({ key: k, label: k[0].toUpperCase() + k.slice(1) + "s", count: counts[k] }))]}
          />
          <Input icon={Search} placeholder="Search concepts" className="mb-3 w-64" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {rows === null ? (
          <div className="space-y-3 border-t border-ink-200 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-9" />)}</div>
        ) : list.length === 0 ? (
          <div className="border-t border-ink-200"><EmptyState icon={Lightbulb} title="No concepts" compact /></div>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Concept</th>
                  <th className={table.th}>Type</th>
                  <th className={table.th}>Papers</th>
                  <th className={cx(table.th, "w-28")} />
                </tr>
              </thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.id} className={table.tr}>
                    <td className={table.td}>
                      <Tooltip content={c.description || undefined}>
                        <span className="font-medium text-ink-900">{c.name}</span>
                      </Tooltip>
                    </td>
                    <td className={table.td}>
                      <span className="inline-flex items-center gap-1.5 text-[13px] capitalize text-ink-700">
                        <span className="h-2 w-2 rounded-full" style={{ background: KIND_COLOR[c.kind] ?? "#98A2B3" }} />
                        {c.kind}
                      </span>
                    </td>
                    <td className={table.td}>
                      <div className="flex flex-wrap gap-1.5">
                        {c.papers.slice(0, 4).map((p) => (
                          <Tooltip key={p.paper_id + p.role} content={`${p.role.replace("_", " ")} · ${p.paper_title}`}>
                            <Link href={`/app/papers/${p.paper_id}?tab=concepts`} className="max-w-[220px] truncate rounded-md border border-ink-200 bg-white px-2 py-0.5 text-xs text-ink-700 hover:border-brand-200 hover:text-brand-700">
                              {p.paper_title || "Paper"}
                            </Link>
                          </Tooltip>
                        ))}
                        {c.papers.length > 4 && <span className="text-xs text-ink-500">+{c.papers.length - 4}</span>}
                      </div>
                    </td>
                    <td className={cx(table.td, "text-right")}>
                      <Tooltip content="Show this concept in the knowledge graph">
                        <Link href={`/app/graph?focus=${encodeURIComponent(c.name)}`} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50">
                          <Network className="h-3.5 w-3.5" /> Graph
                        </Link>
                      </Tooltip>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
