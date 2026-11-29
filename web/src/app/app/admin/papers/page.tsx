"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { FileText, Search } from "lucide-react";
import { AdminPaper, api, errMsg } from "@/lib/api";
import { AdminGuard } from "../AdminGuard";
import { Alert, Card, cx, EmptyState, Input, PageHeader, relTime, Skeleton, StatusPill, table, Tabs } from "@/components/ui";

type F = "all" | "ready" | "processing" | "failed";

export default function AdminPapersPage() {
  return (
    <AdminGuard>
      <Suspense>
        <Papers />
      </Suspense>
    </AdminGuard>
  );
}

function Papers() {
  const router = useRouter();
  const [rows, setRows] = useState<AdminPaper[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const params = useSearchParams();
  const st = params.get("status");
  const [f, setF] = useState<F>(st === "ready" || st === "failed" ? st : st === "processing" ? "processing" : "all");
  const [q, setQ] = useState("");
  useEffect(() => {
    api.admin.papers().then(setRows).catch((e) => setError(errMsg(e)));
  }, []);
  const counts = useMemo(() => {
    const c = { all: 0, ready: 0, processing: 0, failed: 0 } as Record<F, number>;
    rows?.forEach((r) => {
      c.all++;
      if (r.status === "ready") c.ready++;
      else if (r.status === "failed") c.failed++;
      else c.processing++;
    });
    return c;
  }, [rows]);
  const list = (rows ?? []).filter((r) => {
    if (f === "ready" && r.status !== "ready") return false;
    if (f === "failed" && r.status !== "failed") return false;
    if (f === "processing" && !(r.status === "queued" || r.status === "processing")) return false;
    const n = q.trim().toLowerCase();
    return !n || [r.title, r.org, r.workspace, r.arxiv_id].some((v) => v?.toLowerCase().includes(n));
  });
  return (
    <>
      <PageHeader title="All papers" crumbs={[{ label: "Administration", href: "/app/admin" }, { label: "All papers" }]} />
      {error && <Alert>{error}</Alert>}
      <Card pad={false} className="overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-4 px-5 pt-4">
          <Tabs<F>
            className="border-none"
            value={f}
            onChange={setF}
            tabs={[
              { key: "all", label: "All", count: counts.all },
              { key: "ready", label: "Ready", count: counts.ready },
              { key: "processing", label: "In progress", count: counts.processing },
              { key: "failed", label: "Failed", count: counts.failed },
            ]}
          />
          <Input icon={Search} className="mb-3 w-72" placeholder="Search title, org, workspace" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {rows === null ? (
          <div className="space-y-3 border-t border-ink-200 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : list.length === 0 ? (
          <div className="border-t border-ink-200"><EmptyState icon={FileText} title="No papers" compact /></div>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Paper</th>
                  <th className={table.th}>Organization</th>
                  <th className={cx(table.th, "text-right")}>Claims</th>
                  <th className={cx(table.th, "text-right")}>Eqs</th>
                  <th className={cx(table.th, "text-right")}>Results</th>
                  <th className={cx(table.th, "text-right")}>Analyses</th>
                  <th className={table.th}>Status</th>
                  <th className={table.th}>Added</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id} className={cx(table.tr, "cursor-pointer")} onClick={() => router.push(`/app/admin/papers/${r.workspace_id}/${r.id}`)}>
                    <td className={table.td}>
                      <div className="max-w-[420px]">
                        <div className="truncate font-medium text-ink-900">{r.title}</div>
                        <div className="truncate text-[13px] text-ink-500">{r.status === "failed" && r.error ? <span className="text-red-600">{r.error}</span> : r.authors.slice(0, 3).join(", ")}</div>
                      </div>
                    </td>
                    <td className={table.td}>
                      <div className="text-[13px] font-medium text-ink-800">{r.org}</div>
                      <div className="text-xs text-ink-500">{r.workspace}</div>
                    </td>
                    <td className={cx(table.td, "text-right tabular-nums")}>{r.claims}</td>
                    <td className={cx(table.td, "text-right tabular-nums")}>{r.equations}</td>
                    <td className={cx(table.td, "text-right tabular-nums")}>{r.results}</td>
                    <td className={cx(table.td, "text-right tabular-nums")}>{r.analyses}</td>
                    <td className={table.td}><StatusPill status={r.status} /></td>
                    <td className={cx(table.td, "whitespace-nowrap text-[13px] text-ink-500")}>{relTime(r.created_at)}</td>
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
