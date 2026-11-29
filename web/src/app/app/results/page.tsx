"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, Search, Table2 } from "lucide-react";
import { api, CorpusResult, errMsg } from "@/lib/api";
import { useWorkspace } from "@/components/WorkspaceContext";
import { Alert, Badge, Card, cx, EmptyState, Input, PageHeader, Select, Skeleton, table, Tooltip } from "@/components/ui";

export default function ResultsPage() {
  const { wsId } = useWorkspace();
  const router = useRouter();
  const [rows, setRows] = useState<CorpusResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dataset, setDataset] = useState("");
  const [metric, setMetric] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    api.corpusResults(wsId).then(setRows).catch((e) => setError(errMsg(e)));
  }, [wsId]);
  const datasets = useMemo(() => Array.from(new Set((rows ?? []).map((r) => r.dataset))).sort(), [rows]);
  const metrics = useMemo(() => Array.from(new Set((rows ?? []).filter((r) => !dataset || r.dataset === dataset).map((r) => r.metric))).sort(), [rows, dataset]);
  const list = (rows ?? [])
    .filter((r) => (!dataset || r.dataset === dataset) && (!metric || r.metric === metric))
    .filter((r) => !q.trim() || [r.method, r.paper_title, r.setting].some((x) => x?.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => a.dataset.localeCompare(b.dataset) || a.metric.localeCompare(b.metric) || (parseFloat(b.value) || 0) - (parseFloat(a.value) || 0));
  return (
    <>
      <PageHeader title="Results" crumbs={[{ label: "Corpus" }]} meta={rows && <span>{list.length} of {rows.length}</span>} />
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Select value={dataset} onChange={(e) => { setDataset(e.target.value); setMetric(""); }} className="w-56">
          <option value="">All datasets</option>
          {datasets.map((d) => <option key={d} value={d}>{d}</option>)}
        </Select>
        <Select value={metric} onChange={(e) => setMetric(e.target.value)} className="w-48">
          <option value="">All metrics</option>
          {metrics.map((d) => <option key={d} value={d}>{d}</option>)}
        </Select>
        <Input icon={Search} placeholder="Search methods" className="ml-auto w-72" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <Alert>{error}</Alert>}
      <Card pad={false} className="overflow-hidden">
        {rows === null ? (
          <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-9" />)}</div>
        ) : list.length === 0 ? (
          <EmptyState icon={Table2} title="No results" compact />
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Method</th>
                  <th className={table.th}>Dataset</th>
                  <th className={table.th}>Metric</th>
                  <th className={cx(table.th, "text-right")}>Value</th>
                  <th className={table.th}>Paper</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id} className={cx(table.tr, "cursor-pointer", r.is_proposed && "bg-brand-50/40")} onClick={() => router.push(`/app/papers/${r.paper_id}?tab=reader&ref=${r.id}`)}>
                    <td className={table.td}>
                      <span className="flex items-center gap-2 font-medium text-ink-900">
                        {r.method}
                        {r.is_proposed && <Tooltip content="The paper's own method (not a baseline)"><Badge tone="blue">Proposed</Badge></Tooltip>}
                      </span>
                    </td>
                    <td className={table.td}>{r.dataset}</td>
                    <td className={table.td}>{r.metric}</td>
                    <td className={cx(table.td, "text-right font-semibold tabular-nums text-ink-900")}>
                      <Tooltip content={r.verified ? "Number found in the paper text · click to view in PDF" : "Click to view in PDF"}>
                        <span className="inline-flex items-center gap-1.5">
                          {r.verified && <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" />}
                          {r.value}
                        </span>
                      </Tooltip>
                    </td>
                    <td className={cx(table.td, "max-w-[260px] truncate text-[13px]")}>
                      <Link href={`/app/papers/${r.paper_id}`} onClick={(e) => e.stopPropagation()} className="hover:text-brand-700">
                        {r.paper_title}
                      </Link>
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
